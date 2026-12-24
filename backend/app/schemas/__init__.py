import json
from pathlib import Path
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

options = json.loads(
    Path(__file__).with_name("options.json").read_text(encoding="utf-8-sig")
)


class Email(BaseModel):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def normalize(cls, v):
        return v.lower()


class Code(Email):
    purpose: Literal["signup", "reset"]


class Credentials(Email):
    password: str = Field(min_length=1, max_length=128)


class Reset(Credentials):
    password: str = Field(min_length=12, max_length=128)
    code: str = Field(pattern=r"^[0-9]{6}$")


class Signup(Reset):
    name: str = Field(max_length=120, pattern=r"\S")
    accepted: Literal[True]


class Application(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    organization_name: str = Field(min_length=2, max_length=150)
    organization_type: str
    other_organization_type: str | None = Field(default=None, max_length=150)
    organization_description: str = Field(min_length=30, max_length=1500)
    country: str
    organization_size: str
    chatbot_purpose: str = Field(min_length=20, max_length=1000)
    official_email: EmailStr

    @model_validator(mode="after")
    def check(self):
        for field, key in [
            ("organization_type", "types"),
            ("country", "countries"),
            ("organization_size", "sizes"),
        ]:
            if getattr(self, field) not in options[key]:
                raise ValueError("Choose a valid " + field.replace("_", " "))
        if self.organization_type == "other" and not self.other_organization_type:
            raise ValueError("Specify your organization type")
        if self.organization_type != "other":
            self.other_organization_type = None
        return self


class Decision(BaseModel):
    revision: int = Field(gt=0)
    status: Literal["approved", "rejected"]
    reason: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def check(self):
        if self.status == "rejected" and not self.reason.strip():
            raise ValueError("Provide a rejection reason")
        return self
