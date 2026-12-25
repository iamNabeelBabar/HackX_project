from datetime import UTC, datetime, timedelta
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import limiter, settings
from app.db.session import database
from app.main import app
from app.models import Base, Login, Organization, User, now
from app.models.knowledge import Chunk, Job, Source, Usage
from app.schemas.knowledge import Filters
from app.services import embeddings, vectors
from app.services.knowledge_scope import NamespaceResolver, bounds
from app.utils.security import digest
from app.worker import run_once

ROOT = "/api/v1/chatbots"
FAQ = {"question": "When?", "answer": "Tomorrow"}
TEXT = {"title": "Hours", "content": "Open every day"}


class Providers:
    def __init__(self):
        self.records = {}
        self.client = self
        self.calls = 0
        self.fail = ""
        self.callback = None

    def create(self, *, input, model, dimensions):
        return SimpleNamespace(data=[SimpleNamespace(embedding=v) for v in self.embed_documents(input)])

    def embed_documents(self, texts):
        self.calls += 1
        if self.fail == "openai":
            raise TimeoutError
        return [[0.1] * settings.openai_embedding_dimensions for _ in texts]

    def upsert(self, namespace, documents):
        if self.fail == "pinecone":
            raise TimeoutError
        assert namespace
        for doc in documents:
            self.records[namespace, doc["_id"]] = doc
        if self.callback:
            self.callback()

    def fetch(self, namespace, ids):
        from pinecone.models.documents.document import Document

        return SimpleNamespace(
            documents={
                k: Document(self.records[namespace, k])
                for k in ids
                if (namespace, k) in self.records
            }
        )

    def delete(self, namespace, ids):
        assert namespace and ids
        for key in ids:
            self.records.pop((namespace, key), None)


@pytest.fixture
def private_storage():
    with TemporaryDirectory(dir=Path.cwd()) as tmp:
        yield Path(tmp)


@pytest.fixture
def kb(monkeypatch, private_storage):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        execution_options={"schema_translate_map": {"shadowbyte": None}},
    )
    Base.metadata.create_all(engine)
    make = sessionmaker(engine, expire_on_commit=False)

    def db():
        with make() as session:
            yield session

    app.dependency_overrides[database] = db
    limiter.reset()
    monkeypatch.setattr(settings, "knowledge_storage", private_storage)
    monkeypatch.setattr(
        settings, "openai_embedding_price_per_1m_tokens", Decimal("0.02")
    )
    fake = Providers()
    monkeypatch.setattr(embeddings, "model", lambda: fake)
    monkeypatch.setattr(vectors, "client", lambda: fake)
    with make.begin() as session:
        for uid in (1, 2, 3, 4):
            session.add(
                User(
                    id=uid,
                    email=f"test{uid}@example.org",
                    name="Test",
                    kind="individual" if uid < 3 else "organization",
                )
            )
            session.flush()
            if uid >= 3:
                session.add(
                    Organization(id=uid, user_id=uid, status="approved", fields={})
                )
            session.add(
                Login(
                    user_id=uid,
                    method="password",
                    token=digest(str(uid)),
                    expires=now() + timedelta(hours=1),
                )
            )
    c = TestClient(app, headers={"X-Shadow-Request": "1"})
    c.cookies.set("sb_session", "1")

    def bot(workspace="individual"):
        r = c.post(ROOT, json={"name": "Test", "workspace": workspace})
        assert r.status_code == 201, r.text
        return ROOT + "/" + r.json()["id"] + "/knowledge"

    route = bot()

    def work():
        assert run_once(make)

    yield SimpleNamespace(c=c, route=route, bot=bot, work=work, make=make, fake=fake)
    app.dependency_overrides.clear()
    engine.dispose()


def add(k, body=TEXT, path="/texts"):
    r = k.c.post(k.route + path, json=body)
    assert r.status_code == 202, r.text
    return r.json()["id"]


def upload(k, name="a.txt", data=b"example", sid=None):
    path = k.route + "/documents"
    return k.c.request(
        "PUT" if sid else "POST",
        path + ("/" + sid if sid else ""),
        files={"file": (name, data)},
    )


def pdf(blank=False):
    import pymupdf

    with pymupdf.open() as doc:
        page = doc.new_page()
        if not blank:
            page.insert_text((72, 72), "Disposable knowledge")
        return doc.tobytes()


def docx():
    stream = BytesIO()
    with ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:t>Example</w:t></w:p></w:document>',
        )
    return stream.getvalue()


@pytest.mark.parametrize(
    "name,content",
    [("file.pdf", pdf), ("file.docx", docx), ("../file.txt", lambda: b"some text")],
)
def test_document(kb, name, content):
    k = kb
    data = content()
    r = upload(k, name, data)
    assert r.status_code == 202, r.text
    sid = r.json()["id"]
    path = k.route + "/documents/" + sid
    assert upload(k, name, data).status_code == 409
    k.work()
    item = k.c.get(path).json()
    assert item["processing_status"] == "Ready", k.c.get(k.route + "/jobs").text
    assert item["original_filename"].startswith("file.")
    assert k.c.get(path + "/download").content == data
    assert k.c.delete(path).status_code == 202
    assert k.c.get(path + "/download").status_code == 404
    k.work()
    assert not k.fake.records and not list(settings.knowledge_storage.iterdir())


@pytest.mark.parametrize(
    "name,data,status",
    [
        ("a.exe", b"aaa", 415),
        ("a.txt", b"", 422),
        ("a.docx", b"bad", 422),
        ("a.pdf", b"bad", 422),
        ("a.txt", b"\xff", 422),
        ("b.txt", b"<script>", 422),
    ],
)
def test_invalid(kb, name, data, status):
    assert upload(kb, name, data).status_code == status


def test_large(kb, monkeypatch):
    monkeypatch.setattr(settings, "knowledge_max_upload_size_mb", 1)
    assert upload(kb, data=b"x" * 1048577).status_code == 413


def test_faq(kb):
    k = kb
    assert k.c.post(k.route + "/faqs", json={**FAQ, "question": " "}).status_code == 422
    sid = add(k, FAQ, "/faqs")
    assert (
        k.c.post(k.route + "/faqs", json={**FAQ, "question": " when? "}).status_code
        == 409
    )
    assert k.c.post(k.route + f"/sources/{sid}/reindex").status_code == 409
    k.work()
    assert len(k.fake.records) == 1, k.c.get(k.route + "/jobs").text
    assert k.c.get(k.route + "/sources?q=Tomorrow").json()["total"] == 1
    assert (
        k.c.patch(
            k.route + "/faqs/" + sid, json={**FAQ, "answer": "Friday"}
        ).status_code
        == 202
    )
    k.work()
    assert len(k.fake.records) == 1
    ns, key = next(iter(k.fake.records))
    assert ns == "individual_1" and ":v2:" in key
    assert k.c.get(k.route + "/faqs/" + sid).json()["answer"] == "Friday"
    assert k.c.get(k.route + f"/sources/{sid}/versions").json()["total"] == 2
    assert (
        k.c.post(
            k.route + "/faqs/bulk", json=[{"question": "Other", "answer": "a"}, FAQ]
        ).status_code
        == 409
    )
    assert k.c.get(k.route + "/faqs").json()["total"] == 1


def test_metadata_usage(kb, monkeypatch):
    k = kb
    sid = add(k)
    k.work()
    assert (
        k.c.patch(
            k.route + "/texts/" + sid, json={**TEXT, "title": "Updated"}
        ).status_code
        == 202
    )
    k.work()
    assert k.c.post(k.route + f"/sources/{sid}/reindex").status_code == 202
    k.work()
    assert k.fake.calls == 1 and len(k.fake.records) == 1
    usage = k.c.get(k.route + "/usage/summary?source_id=" + sid).json()
    assert usage["tokens"] > 0
    assert (
        Decimal(usage["cost"]) == Decimal(usage["tokens"]) * Decimal("0.02") / 1000000
    )
    assert k.c.get(k.route + "/usage/history").json()["total"] == 1
    monkeypatch.setattr(settings, "openai_embedding_price_per_1m_tokens", None)
    add(k, FAQ, "/faqs")
    k.work()
    assert k.c.get(k.route + "/summary").json()["cost"] is None
    with pytest.raises(vectors.ConfigurationError):
        embeddings.validate([[1]], 1)


def test_replacement(kb):
    k = kb
    sid = upload(k).json()["id"]
    k.work()
    assert upload(k, "scan.pdf", pdf(True), sid).status_code == 202
    k.work()
    assert "OCR" in k.c.get(k.route + "/jobs").json()["items"][0]["error"]
    path = k.route + "/documents/" + sid
    assert k.c.get(path + "/download").content == b"example"
    assert upload(k, data=b"new", sid=sid).status_code == 202
    k.work()
    assert k.c.get(path + "/download").content == b"new"
    assert len(k.fake.records) == 1


def test_access(kb):
    k = kb
    sid = add(k)
    other = k.bot()
    assert k.c.get(other + "/texts/" + sid).status_code == 404
    assert k.c.delete(other + "/texts/" + sid).status_code == 404
    assert k.c.get(other + "/sources").json()["total"] == 0
    k.c.cookies.set("sb_session", "2")
    assert k.c.get(k.route + "/summary").status_code == 404
    assert k.c.get(ROOT + "?workspace=organization").status_code == 403
    k.c.cookies.set("sb_session", "3")
    k.route = k.bot("organization")
    add(k)
    k.work()
    k.work()
    assert {ns for ns, key in k.fake.records} == {"individual_1", "organization_3"}
    k.c.cookies.set("sb_session", "4")
    assert k.c.get(k.route + "/sources").status_code == 404
    k.c.cookies.clear()
    assert k.c.get(k.route + "/sources").status_code == 401


def test_dates_and_preview(kb):
    k = kb
    sid = add(k)
    k.work()
    with k.make.begin() as db:
        db.scalar(select(Source)).created_at = datetime(
            2026, 12, 15, 18, 59, 59, 999999, tzinfo=UTC
        )
    filters = {"start": "2026-12-01", "end": "2026-12-15", "timezone": "Asia/Karachi"}
    assert bounds(Filters(**filters))[1] == datetime(2026, 12, 15, 19, tzinfo=UTC)
    assert k.c.get(k.route + "/sources", params=filters).json()["total"] == 1
    assert (
        k.c.get(k.route + "/sources", params={**filters, "end": "2026-12-14"}).json()[
            "total"
        ]
        == 0
    )
    assert (
        k.c.get(
            k.route + "/sources", params={**filters, "end": "2026-11-01"}
        ).status_code
        == 422
    )
    assert k.c.get(k.route + "/sources?timezone=invalid").status_code == 422

    def preview(filters):
        r = k.c.post(k.route + "/bulk/preview", json={"filters": filters}).json()
        assert r["count"] == r["chunks"] == 1
        return {"preview": r["preview"], "filters": filters, "confirm": True}

    stale = preview({})
    add(k, FAQ, "/faqs")
    k.work()
    assert k.c.post(k.route + "/bulk/delete", json=stale).status_code == 409
    body = preview(filters)
    assert (
        k.c.post(k.route + "/bulk/delete", json={**body, "filters": {}}).status_code
        == 409
    )
    assert k.c.post(k.route + "/bulk/delete", json=body).status_code == 202
    assert k.c.get(k.route + "/texts/" + sid).status_code == 404
    k.work()
    assert len(k.fake.records) == 1
    assert k.c.get(k.route + "/faqs").json()["total"] == 1


@pytest.mark.parametrize("provider", ["openai", "pinecone"])
def test_recover(kb, provider):
    k = kb
    k.fake.fail = provider
    add(k)
    k.work()
    with k.make.begin() as db:
        job = db.scalar(select(Job))
        assert job.retry_count == 1
        job.available_at = now()
    k.fake.fail = ""
    k.work()
    assert len(k.fake.records) == 1
    with k.make() as db:
        rows=db.scalars(select(Usage)).all()
        assert len([row for row in rows if row.status=="Succeeded"]) == 1
        assert len([row for row in rows if row.status=="Failed"]) == int(provider=="openai")


def test_delete_during_ingestion(kb):
    k = kb
    sid = add(k)
    k.fake.callback = lambda: k.c.delete(k.route + "/texts/" + sid)
    k.work()
    k.work()
    assert not k.fake.records
    assert k.c.get(k.route + "/sources").json()["total"] == 0


def test_expiration(kb):
    k = kb
    add(k, {**TEXT, "expires_at": "2020-05-02T00:00:00Z"})
    k.work()
    with k.make() as db:
        s = db.scalar(select(Source))
        scope = NamespaceResolver.resolve(db, db.get(User, 1), s.chatbot_id)
        assert not scope.authoritative(db, [db.scalar(select(Chunk.vector_id))])
    assert k.c.get(k.route + "/sources?visibility=Expired").json()["total"] == 1


def test_bulk_visibility_and_validity(kb):
    k = kb
    sid = add(k)
    k.work()
    body = {"ids": [sid], "filters": {}}
    route = k.route + "/bulk/"
    assert k.c.post(route + "reindex", json=body).status_code == 202
    k.work()
    assert k.c.post(route + "archive", json=body).status_code == 202
    k.work()
    assert not next(iter(k.fake.records.values()))["is_active"]
    assert (
        k.c.patch(
            route + "status", json={**body, "visibility_status": "Active"}
        ).status_code
        == 202
    )
    k.work()
    assert (
        k.c.patch(
            route + "validity",
            json={**body, "effective_from": "2098-01-01T00:00:00Z", "expires_at": None},
        ).status_code
        == 202
    )
    k.work()
    assert k.fake.calls == 1
    with k.make() as db:
        s = db.scalar(select(Source))
        scope = NamespaceResolver.resolve(db, db.get(User, 1), s.chatbot_id)
        assert not scope.authoritative(db, [db.scalar(select(Chunk.vector_id))])
    assert (
        k.c.patch(
            route + "status",
            json={**body, "namespace": "other", "visibility_status": "Inactive"},
        ).status_code
        == 422
    )


def test_retry_stale_and_revocation(kb):
    k = kb
    sid = add(k)
    with k.make.begin() as db:
        db.scalar(select(Job)).status = "Embedding"
        db.get(User, 1).kind = "unselected"
    k.work()
    assert not k.fake.calls
    with k.make.begin() as db:
        db.get(User, 1).kind = "individual"
    url = k.route + "/sources/" + sid + "/retry"
    assert k.c.post(url).status_code == 202
    assert k.c.post(url).status_code == 409
    k.work()
    assert len(k.fake.records) == 1


def test_isolated_search_and_deleted_records(kb, monkeypatch):
    k = kb
    sid = add(k)
    k.work()
    k.route = k.bot()
    add(k, {**TEXT, "content": "Different assistant"})
    k.work()

    def search(**kwargs):
        assert kwargs["namespace"] == "individual_1"
        assert kwargs["filter"]["$and"][0] == {
            "chatbot_id": {"$eq": k.route.split("/")[-2]}
        }
        return SimpleNamespace(
            matches=[SimpleNamespace(id=key) for _, key in k.fake.records]
        )

    monkeypatch.setattr(k.fake, "search", search, raising=False)
    with k.make() as db:
        source = db.scalar(
            select(Source)
            .where(Source.title == TEXT["title"])
            .order_by(Source.created_at.desc())
        )
        scope = NamespaceResolver.resolve(db, db.get(User, 1), source.chatbot_id)
        assert vectors.search(db, scope, [0.1] * 1536) == ["Different assistant"]
    assert k.c.get(k.route + "/texts/" + sid).status_code == 404


def test_dst_boundaries_and_immutable_dates(kb):
    start, end = bounds(
        Filters(timezone="America/New_York", start="2026-03-08", end="2026-03-08")
    )
    assert end - start == timedelta(hours=23)
    assert (
        kb.c.post(
            kb.route + "/texts", json={**TEXT, "created_at": start.isoformat()}
        ).status_code
        == 422
    )
    assert kb.c.get(kb.route + "/sources?namespace=unsafe").status_code == 422
    assert (
        kb.c.post(
            kb.route + "/bulk/delete",
            json={"filters": {}, "preview": "untrusted", "confirm": False},
        ).status_code
        == 422
    )


def test_download_job_and_confirmation_scope(kb):
    k = kb
    row = upload(k).json()
    k.work()
    preview = k.c.post(k.route + "/bulk/preview", json={"filters": {}}).json()[
        "preview"
    ]
    other = k.bot()
    assert k.c.get(other + "/documents/" + row["id"] + "/download").status_code == 404
    assert k.c.get(other + "/jobs/" + row["job_id"]).status_code == 404
    assert (
        k.c.post(
            other + "/bulk/delete",
            json={"filters": {}, "preview": preview, "confirm": True},
        ).status_code
        == 409
    )
    assert k.c.get(k.route + "/documents/" + row["id"] + "/download").status_code == 200
