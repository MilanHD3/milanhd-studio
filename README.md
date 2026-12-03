# ⚡ MilanHD Support Center

Ticket-System für die MilanHD Community: Support-Portal für Mitglieder, Dashboard und Chat für das Team, Discord-Login und Discord-Benachrichtigungen.

## Funktionen
- Login über Discord (OAuth2), kein eigenes Passwort
- Tickets mit 8 Kategorien, Betreff, Beschreibung und optionalem Anhang (PNG/JPG/GIF/WEBP/PDF/TXT, max. 8 MB)
- Team-Dashboard mit Suche, Filtern (offen, geschlossen, unbearbeitet) und Status-Badges
- Ticket-Chat mit Verlauf, Zeitstempeln, Anhängen, Zuweisung, Schließen und Wieder-Öffnen
- Rollen: ➥ \| MilanHD (Vollzugriff), Community Management, Head Moderator, Moderator
- Team-Verwaltung im Dashboard (Mitglieder per Discord-ID hinzufügen, Rolle ändern, entfernen)
- Berechtigungen pro Rolle und Kategorie einstellbar
- Statistiken: Gesamt, offen, in Bearbeitung, geschlossen, pro Kategorie, pro Teammitglied
- Discord-Webhook bei neuem Ticket, neuer Nachricht, Zuweisung und Schließung

## Sicherheit
- Alle Rechteprüfungen laufen auf dem Server; fremde Tickets und Anhänge liefern „nicht gefunden“
- Session-Cookie: httpOnly, SameSite=Lax, Secure in Produktion; CSRF-Schutz über Pflicht-Header
- Rate-Limit, Helmet-Sicherheits-Header, Upload-Prüfung mit Zufallsdateinamen
- Secrets nur in `.env` (nicht ins Repository einchecken)

## Einrichtung
1. **Discord-Anwendung** unter https://discord.com/developers/applications anlegen.
   - OAuth2 → Redirect: `https://DEINE-DOMAIN/auth/callback`
   - Optional Bot: „Server Members Intent“ aktivieren, Bot einladen (nur nötig, wenn Discord-Rollen automatisch Teamrechte geben sollen)
2. **Webhook** im Benachrichtigungs-Kanal anlegen (Kanal → Integrationen → Webhooks).
3. **Konfiguration**: `cp .env.example .env` und ausfüllen.

| Variable | Bedeutung |
|---|---|
| `BASE_URL` | Öffentliche URL, z. B. `https://support.deine-domain.de` |
| `SESSION_SECRET` | Langer Zufallswert (mind. 24 Zeichen) |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Aus dem Developer Portal |
| `ADMIN_IDS` | Discord-IDs der Haupt-Admins, mit Komma getrennt |
| `WEBHOOK_URL` | Discord-Webhook für Benachrichtigungen |
| `BOT_TOKEN`, `GUILD_ID`, `ROLE_*` | Optional: Teamrechte aus Discord-Rollen |
| `DATA_DIR` | Ordner für Datenbank und Uploads |

4. **Starten**
```bash
npm install
npm start
```
oder mit Docker:
```bash
docker compose up -d --build
```
5. **HTTPS** davorschalten (z. B. Caddy oder nginx) und `NODE_ENV=production` setzen. Ohne HTTPS ist der Login nicht sicher.

## Team verwalten
Als Haupt-Admin (`ADMIN_IDS`) anmelden → Tab „👥 Team“ → Discord-ID, Name und Rolle eintragen. Die Discord-ID findest du mit aktiviertem Entwicklermodus per Rechtsklick auf das Profil → „Benutzer-ID kopieren“.

## Projektstruktur
```
server.js        API, Login, Rechteprüfung, Webhook
public/          Oberfläche (index.html, app.js, style.css)
Dockerfile, docker-compose.yml
```

## Geplant
- Privater Discord-Ticketkanal per Bot mit Nachrichten-Sync
- Verwaltung der Kategorien im Dashboard
