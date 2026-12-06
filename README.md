# DIRNEX

Architecture séparée en trois dossiers uniques :

- `frontend/` : site public, Back-office `DIRNEX ADMIN`, thèmes `THEMES/light/` & `THEMES/dark/`, styles, scripts et médias (`assets/images/`).
- `backend/` : serveur HTTP + API REST (`server.py`) et passerelle mail SMTP (`mailer.py`).
- `database/` : schéma relationnel (`schema.sql`), données initiales (`seed.sql`), couche d'accès (`db.py`) et base SQLite (`dirnex.db`).

Pour une description technique complète (schéma SQLite, API REST, sécurité, performance, déploiement et protocole d'évaluation), consulter [DOCUMENTATION.md](DOCUMENTATION.md).

## Lancement

```powershell
python backend/server.py
```

Puis ouvrir `http://127.0.0.1:8766/index.html` ou `http://127.0.0.1:8766/admin.html`.
