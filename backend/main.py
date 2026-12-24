from urllib.parse import urlsplit

import uvicorn

from app.core.config import settings
from app.main import app

__all__ = ["app"]

if __name__ == "__main__":
    port = urlsplit(settings.api_url).port or 8000
    uvicorn.run(app, host="127.0.0.1", port=port, access_log=False)
