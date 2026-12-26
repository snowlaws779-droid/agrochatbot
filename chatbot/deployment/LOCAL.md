# AgroChatbot local production build

Extract the ZIP first. Run these commands from the extracted folder with Python 3.11 or later. The frontend is prebuilt and needs no Node.js installation.

## Try the offline demo

Serve only the frontend folder so configuration and backend code stay private.

```powershell
py -3.11 -m http.server 4173 --bind 127.0.0.1 --directory frontend
```

Open [the offline demo](http://127.0.0.1:4173/?demo). It uses fictional weather and scripted replies. No credentials are needed.

## Run live chat

Keep the first terminal open. In a second PowerShell terminal at the extracted folder, run the following once.

```powershell
Set-Location backend
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Fill in `ANTHROPIC_API_KEY` in the private `backend/.env` file. Leave `ANTHROPIC_MODEL` blank for the default. Live questions and reference searches can use credits. Set both `CLERK_PUBLISHABLE_KEY` and `MONGODB_URI` to enable accounts, saved cities and chat history. With both blank, chat runs locally without sign-in or persistence. The remaining fields are for hosting.

Start the API from the backend folder.

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Open [live chat](http://127.0.0.1:4173/). Keep both servers on loopback. Use Ctrl+C to stop them. Never redistribute a filled-in configuration.

Weather data comes from [Open-Meteo](https://open-meteo.com/). Forecasts are estimates. Check official warnings before making operational decisions.
