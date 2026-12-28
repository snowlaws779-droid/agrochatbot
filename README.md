# AgroChatbot

AgroChatbot helps shipping and operations teams compare weather in Bangalore, Hyderabad and Delhi. Ask a question, choose a follow-up, or use the interactive charts to compare departure times across a 14-day forecast.

The four displayed factors are temperature, humidity, precipitation chance and rainfall amount. Forecasts come from [Open-Meteo](https://open-meteo.com/). Check official warnings before making operational decisions.

## Try it without credentials

Download **AgroChatbot-production.zip** from [Releases](https://github.com/snowlaws779-droid/agrochatbot/releases/latest), extract it, and follow its README. The demo runs on your computer with scripted replies and fictional weather.

To run the demo from source, use Node.js 22.12 or later and npm.

```sh
cd chatbot/frontend
npm ci
npm run dev
```

Open [the demo](http://localhost:5173/?demo). Try “When is the best day to start this export?” and choose a product and city.

## Run with live data

Keep the frontend running. In a second terminal, open `chatbot/backend` and follow the [Python setup](chatbot/backend/README.md#run-locally). Use Python 3.11 or later. Copy `.env.example` to `.env` in that folder and supply your own values. Never commit the filled-in file.

| Setting | When it is needed |
| --- | --- |
| `ANTHROPIC_API_KEY` | Live chat and optional reference searches. These can incur charges. |
| `ANTHROPIC_MODEL` | Optional model override. Leave blank to use the default with built-in usage accounting. |
| `CLERK_PUBLISHABLE_KEY` and `MONGODB_URI` | Sign-in, saved chats, city preferences, memories, usage and shared forecasts. Set both for accounts. |
| `CRON_SECRET` | Authentication for scheduled refreshes on Vercel. Use a private random value. |
| `AGRO_DOMAIN` and `AGRO_LEGACY_DOMAIN` | Optional additional hostnames for a primary site and an old address you still control. |

Open [live chat](http://localhost:5173/). Keep unsigned local testing on loopback. Hosted chat requires sign-in. The account budget is an application estimate and does not limit total provider charges across users.

## How it works

- The [React and TypeScript frontend](chatbot/frontend/README.md) renders a limited set of interactive components. It never executes model-generated code.
- The [FastAPI backend](chatbot/backend/README.md) verifies Clerk sessions, scopes saved data to the account, requests weather and checks model responses.
- Open-Meteo supplies up to 15 hourly variables per city. Sonnet receives five core variables automatically and can request any combination of the ten additional variables in one call. For example, it can compare visibility and wind gusts for a truck departure. Charts still show only the four factors listed above.
- With MongoDB, all workers share one indexed forecast per city. The cache expires each quarter-hour or sooner if current conditions reach 30 minutes old. Updated forecasts appear separately from earlier answers.

## Test and package

From `chatbot/frontend`, run `npm test`, `npm run lint -- --deny-warnings` and `npm run build`. After changing the chart catalogue, regenerate its backend copy with `node export-catalog.mjs`.

From `chatbot/backend`, use the activated Python environment to run `python -m unittest discover`. Set `RUN_MONGO_TESTS=1` with a separate development MongoDB database to include integration tests.

After building the frontend, run `python chatbot/prepare_vercel.py --zip` from the repository root for the local ZIP. It includes the compiled frontend, the Python runtime files and an empty configuration template.

For Vercel, run `python chatbot/prepare_vercel.py` and deploy the printed directory. Set hosted values privately in the Vercel project. If migrating a domain, also supply both hostnames in the shell before packaging so the old homepage redirects and authenticated API requests remain on their original host. The deployment includes a scheduled weather refresh every 15 minutes. Requests also check for expired data.
