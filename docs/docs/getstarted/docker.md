---
sidebar_position: 2
---

# Running UnitTCMS with Docker

First, clone the repository.

```bash
git clone https://github.com/kimatata/unittcms.git
```

and start container with the following command.

```bash
cd unittcms
docker compose up -d --build
```

then, you can access the app at `http://localhost:8000`

Database migrations run automatically. The working database and signing key are stored
in `backend/database/`, and uploaded files are stored in `backend/public/uploads/`.
These directories are mounted from the host and survive container recreation.
On the first start, `database-backup.sqlite` is used if present and no working
`database.sqlite` exists. Otherwise, a new database is created.

To view logs, run `docker compose logs -f`. To stop the app, run `docker compose down`.
To start it again, run `docker compose up -d`.
