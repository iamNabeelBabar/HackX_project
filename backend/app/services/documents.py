import hashlib
import io
import re
from functools import lru_cache
from uuid import uuid4
from zipfile import ZipFile

import tiktoken
from defusedxml import ElementTree
from fastapi import HTTPException

from app.core.config import settings as cfg
from app.models.knowledge import FAQ, Chunk

MIME = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".txt": "text/plain",
}


class InvalidDocument(ValueError):
    pass


class LocalStorage:
    def path(self, key):
        if not re.fullmatch(r"[a-f0-9]{32}\.(pdf|txt|docx)", key):
            raise InvalidDocument("Invalid document reference.")
        return cfg.knowledge_storage / key

    def save(self, key, data):
        path = self.path(key)
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with path.open("xb") as target:
            target.write(data)

    def remove(self, key):
        self.path(key).unlink(missing_ok=True)


storage = LocalStorage()


def validate_docx(data):
    with ZipFile(io.BytesIO(data)) as archive:
        files = archive.infolist()
        names = set(archive.namelist())
        if (
            len(files) > 2000
            or len(names) != len(files)
            or sum(f.file_size for f in files) > 64 * 1024**2
            or not {"[Content_Types].xml", "word/document.xml"} <= names
        ):
            raise InvalidDocument("Invalid or oversized DOCX archive.")
        for file in files:
            name = file.filename.lower()
            if (
                re.search(
                    r"(^/|\\|:|\.\.|vbaproject|activex|embeddings/|\.(exe|bin|js|cmd)$)",
                    name,
                )
                or file.flag_bits & 1
            ):
                raise InvalidDocument("Unsafe or encrypted DOCX attachment.")
            if name.endswith((".rels", ".xml")):
                xml = archive.read(file)
                if re.search(
                    rb"(macroEnabled|DDEAUTO|INCLUDETEXT|INCLUDEPICTURE)",
                    xml,
                    re.IGNORECASE,
                ):
                    raise InvalidDocument("Active document content is not supported.")
                root = ElementTree.fromstring(xml)
                if name == "word/document.xml" and not root.tag.endswith("}document"):
                    raise InvalidDocument("Invalid Word document.")
                if name.endswith(".rels") and any(
                    r.get("TargetMode") == "External"
                    and not r.get("Type", "").endswith("/hyperlink")
                    for r in root
                ):
                    raise InvalidDocument("Linked external content is not supported.")


def validate_pdf(data):
    import pymupdf

    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-2048:]:
        raise InvalidDocument("Invalid PDF.")
    with pymupdf.open(stream=data, filetype="pdf") as pdf:
        if pdf.needs_pass:
            raise InvalidDocument("Remove the PDF password and upload again.")
        if (
            pdf.is_repaired
            or pdf.page_count > 2000
            or not pdf.page_count
            or pdf.xref_length() > 100000
        ):
            raise InvalidDocument("Damaged PDF or too many pages.")
        if pdf.embfile_count() or any(
            re.search(
                r"/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|SubmitForm|OpenAction)\b",
                pdf.xref_object(i),
            )
            for i in range(1, pdf.xref_length())
        ):
            raise InvalidDocument("Active PDF content is not supported.")


def upload(file, *, max_mb=None):
    name = re.sub(
        r"[^\w .()-]", "_", re.split(r"[/\\]", file.filename or "")[-1]
    ).strip(" .")[-180:]
    ext = "." + name.split(".")[-1].lower()
    if ext not in MIME:
        raise HTTPException(415, "Choose a PDF, DOCX or UTF-8 TXT file.")
    max_mb=max_mb or cfg.knowledge_max_upload_size_mb
    limit = max_mb * 1024**2
    data = file.file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"File exceeds {max_mb} MB.")
    if not data.strip():
        raise HTTPException(422, "The document is empty.")
    try:
        if ext == ".pdf":
            validate_pdf(data)
        elif ext == ".docx":
            validate_docx(data)
        else:
            text = data.decode("utf-8-sig")
            if not text.strip() or re.search(
                r"[\x00-\x08\x0e-\x1f]|^\s*(%PDF-|PK\x03|<(!doctype|html|script))",
                text,
                re.IGNORECASE,
            ):
                raise InvalidDocument("Expected a non-empty plain UTF-8 text file.")
    except InvalidDocument as exc:
        raise HTTPException(422, str(exc)) from None
    except Exception:  # noqa: BLE001 - third-party parsers raise format-specific exceptions
        raise HTTPException(422, "Corrupt document or unsupported encoding.") from None
    return data, {
        "storage_key": uuid4().hex + ext,
        "original_filename": name,
        "mime_type": MIME[ext],
        "file_size_bytes": len(data),
    }


def pages(db, version):
    if version.storage_key:
        from langchain_community.document_loaders import (
            Docx2txtLoader,
            PyMuPDFLoader,
            TextLoader,
        )

        path = storage.path(version.storage_key)
        factory = {
            ".pdf": PyMuPDFLoader,
            ".docx": Docx2txtLoader,
            ".txt": lambda p: TextLoader(p, encoding="utf-8-sig"),
        }
        if not path.is_file():
            raise InvalidDocument("Private file is missing. Replace this document.")
        try:
            for doc in factory[path.suffix](str(path)).lazy_load():
                page = doc.metadata.get("page")
                yield doc.page_content, page + 1 if page is not None else None
        except Exception:  # noqa: BLE001 - third-party parsers raise format-specific exceptions
            raise InvalidDocument(
                "Could not extract document text. Check the file and replace it."
            ) from None
    elif version.content:
        yield version.content, None
    else:
        faq = db.get(FAQ, version.id)
        yield faq_text(faq), None


def faq_text(faq):
    return f"Question: {faq.question}\nAnswer: {faq.answer}"


@lru_cache
def encoding():
    return tiktoken.encoding_for_model(cfg.openai_embedding_model)


def tokens(text):
    return len(encoding().encode_ordinary(text))


def split(db, version):
    from langchain_text_splitters import RecursiveCharacterTextSplitter

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=cfg.knowledge_chunk_size,
        chunk_overlap=cfg.knowledge_chunk_overlap,
        length_function=tokens,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    index = length = 0
    for text, page in pages(db, version):
        version.total_pages = page
        length += len(text)
        if length > 25_000_000:
            raise InvalidDocument(
                "Too much extracted text. Split this file into smaller documents."
            )
        clean = "\n".join(
            line.rstrip() for line in text.replace("\x00", "").splitlines()
        ).strip()
        if not clean:
            continue
        heading = None
        for piece in splitter.split_text(clean):
            if not piece.strip():
                continue
            title = re.search(r"(?m)^#{1,6}\s+(.{1,150})$", piece)
            if title:
                heading = title[1]
            count = tokens(piece)
            if count > 8191 or index >= 25000:
                raise InvalidDocument(
                    "Document exceeds indexing limits. Split it into smaller files."
                )
            yield Chunk(
                version_id=version.id,
                chunk_text=piece,
                chunk_index=index,
                page_number=page,
                section_title=heading,
                chunk_hash=hashlib.sha256(piece.encode()).hexdigest(),
                token_count=count,
                vector_id=f"{version.source_id}:v{version.number}:chunk:{index}",
            )
            index += 1
    if not index:
        raise InvalidDocument(
            "No extractable text. Scanned files require OCR, which is unavailable."
        )
