# Mafia Backend

This backend is intentionally small and dependency-free. It serves `mafia.html`, provides installable PWA assets, and stores the latest encrypted-by-obscurity room backup so a remaining player can recover the game if the original host leaves.

Room backups are stored in `.mafia-data/rooms.json` by default. Set `DATA_DIR=/some/path` if your host provides a persistent disk directory.

## Run Locally

```bash
npm start
```

Then open:

```text
http://localhost:8787
```

## Host From Your Phone On The Same Wi-Fi

1. Run `npm start` on your computer.
2. Find your computer's local IP address.
   - macOS: System Settings -> Wi-Fi -> Details -> IP Address.
3. On your phone, open:

```text
http://YOUR_LOCAL_IP:8787
```

4. Tap `Host a Game`.
5. Share the invite from the lobby.

Your computer must stay awake while using this local backend. The host phone should also keep the browser tab open.

## Deploy Online

Upload this `outputs` folder to a Node-capable host such as Render, Railway, Fly.io, or a small VPS. Static-only hosts like Netlify Drop can host the HTML, but they cannot run `server.js`, so backend recovery will not be available there.

When deployed online, everyone opens the public HTTPS URL, and the invite links will include the room code automatically.

Useful health check:

```text
/api/health
```
