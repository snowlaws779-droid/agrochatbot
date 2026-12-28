# Local API walkthrough

See the [frontend guide](../frontend/README.md) to start the chat screen. The routes below are local. On Vercel the same routes start with `/api` and chat always requires sign-in.

## Daily API budget

Each signed-in account gets $1 across all chats until midnight India time. GET /usage returns remainingUsd, limitUsd and resetsAt. Old message counts are ignored. Each provider request, including follow-ups, rewrites and uncached searches, reserves an estimate in MongoDB before sending. Insufficient funds return HTTP 429 even if a small balance remains. Reported usage replaces the estimate, including for truncated replies. Uncertain failures retain the reservation until reset. Search sizes vary and can exceed estimates. This is an application budget, not a guaranteed invoice cap.

See billing.py for [standard pricing](https://platform.claude.com/docs/en/about-claude/pricing) and storage.DAILY_BUDGET for the limit in tenths of a microdollar. Require authentication before hosting. The unsigned prototype is unmetered and there is no combined spending cap.

## Preferred cities and weather cache

Accounts without saved cities choose one to three of Bangalore, Hyderabad and Delhi. Settings lets them edit the same list. FastAPI reads and saves the list in MongoDB through authenticated GET and PUT requests to `/preferences/cities`. After sign-in, React fetches `{"user_cities": ["Delhi", "Bangalore"]}` separately from authentication. The city names are keys into the shared forecast cache. The model uses the city named in the question first, then the active conversation, a relevant recurring memory and finally the saved cities. If a single-site question still has several possible answers, it asks which city. A one-off question about Delhi leaves the saved cities unchanged.

The backend checks selected cities in the background at sign-in and after preference changes. Server instances using the same MongoDB database share one `weather_cache` document per city, indexed by `_id`. Each holds 14 days of hourly weather and separate model inputs. A snapshot expires at the next IST quarter-hour or when the conditions reach 30 minutes old, whichever comes first. Every read checks expiry. One worker claims the refresh for up to 30 seconds. A failed fetch starts a shared 20-second retry cooldown. Expired data is never returned as a fresh forecast.

In production, keep `CRON_SECRET` set in Vercel. The `refresh-weather` schedule in `chatbot/deployment/vercel.json` sends an authenticated POST to `/api/refresh-weather` every 15 minutes to check all three cities. Hobby runs can start anywhere in that interval. A request arriving first refreshes the city immediately. Locally, FastAPI checks all cities at startup and each quarter-hour with MongoDB configured. Without a database, the local API uses independent in-memory dictionaries on demand.

Each visible client requests its saved cities and cities in the latest weather reply from `/weather/{city}`. The browser uses `expiresAt` to time the next request, checks again when the tab regains focus and retries failures after 30 seconds. It displays new data separately from saved answers. These requests do not call the chat model.

## Last-resort search

Only POST /chat can use the hosted web search tool. GET /weather/{city} stays Open-Meteo only. The model can request up to two forecast rounds and decide whether a missing public fact justifies one reference lookup, even during an outage. No outage forces a search. Users can opt out with “Open-Meteo only”. The model flags unsupported facts or asks for missing user details. RAG is out of scope. Missing optional measurements alone do not justify a search. For a multi-city outage only the selected city is searched, using the first requested hourly date or today in India. The app requires the place and date in the cited excerpt and shows a referral if verification fails.

For supported crops, model-selected storage and handling lookups can use APEDA, ICAR, UC Davis Postharvest or FAO. See fallback.py for the English matching rules. Search uses the existing model credentials and may cost credits. Only a template with a city and date or a crop is sent in the separate search request. Each Python process reuses successful reference searches for 15 minutes and misses for 60 seconds.

The optional reference field contains plain text and HTTPS source links. It is stored alongside the message and never compiled as a chart. A missing citation, tool error or search timeout cannot replace a valid weather snapshot. Run the simulated 36-request outage test with the backend virtual environment using `python -m unittest test_fallback.FallbackTests.test_outage_burst`.

For decisions, Claude can select any subset of the ten optional fields, including all ten, in `additional_variables`. See `weather_context.py` for the allowed names and purposes. One Open-Meteo request per city gets all 15 hourly fields for 14 days (336 hours) and the five current fields. Python sends the model summaries of the five baseline fields plus only the extras it requests. The separate limit of three dates per call applies to hourly detail. The browser receives four factors because rain and showers are combined. Missing optional series do not invalidate the forecast. If the service rejects the combined request with HTTP 400 or 422, Python retries with the baseline alone. An optional failure leaves the base report available. The browser gets the standard weather snapshot and the final answer. A response mentioning restricted fields can trigger one additional Claude request.

## Run locally

Open PowerShell in this folder. On a new machine with Python 3.11, run these setup commands once.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Put the key after the equals sign on the first line of .env. Keep that file private. It is read on each valid chat request.

Start the local server and leave this terminal open. Stop it with Ctrl+C.

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --reload
```

Open http://127.0.0.1:8000/docs and expand a route. Click **Try it out** and **Execute**. Try `GET /cities` and `GET /weather/Delhi` without using model credits. Daily precipitation chance is the highest hourly probability. Rainfall sums the 24 preceding-hour intervals ending at 01:00 through the following midnight IST. The extra midnight returned by Open-Meteo closes the final day. Each public forecast still contains 336 hourly timestamps. Live requests never fall back to samples.

In temporary local mode, `POST /chat` accepts a body such as `{"message":"What details do you need to plan an export from Delhi?"}`. The browser can supply up to six previous exchanges in `history`. With Clerk configured, use the signed-in frontend instead. It sends a session token and `chat_id`, and the backend loads the last six exchanges for that account and chat from MongoDB.

One chat message can use several paid calls. Sonnet can ask for weather, read the result and request more detail. [reply_options.py](reply_options.py) makes a separate Haiku call for follow-up buttons when no forecast request has failed. If the labels are invalid, the call times out or the budget can’t cover it, the main answer still goes through.

In a second terminal in this folder, try the client examples.

```powershell
# GET and an intentionally invalid POST, both free
.\.venv\Scripts\python.exe example.py
# Same plus one live question
.\.venv\Scripts\python.exe example.py --chat
# Offline tests with a simulated Claude API
.\.venv\Scripts\python.exe -m unittest
```

Read [example.py](example.py) alongside [main.py](main.py). FastAPI validates the client’s JSON. Only the backend sends the model key to Anthropic. Keep the local server on loopback because anyone who can reach an unsigned instance could use your credits.

## Sign-in and saved chats

1. Supply a MongoDB connection URI with read/write access to the agrochatbot database in MONGODB_URI. Use a separate database for development and tests. Restart the backend after adding or changing the URI.
2. In the [Clerk dashboard](https://dashboard.clerk.com/), create or select the AgroChatbot application, enable your preferred sign-in method and copy the development **publishable** key from API Keys. Set CLERK_PUBLISHABLE_KEY in backend/.env. Leave the Anthropic key and MongoDB URI private. This integration only needs Clerk's public key with standard Clerk session claims. No Clerk secret goes in the browser.
3. Start FastAPI and the React app. After adding the key, reload the page. The backend reads the key per request. The browser gets the public key through GET /config. Before configuration, local chat is temporary, and saved endpoints return 401. After configuration, /chat requires sign-in too. The unauthenticated example.py chat request will then return 401. Keep the app local.
4. Sign in and enable **Use memory** in Settings. Say “I usually ship fruit from Delhi” in chat and check the saved list. Turn memory off and start a new chat. The chatbot skips reading and saving cross-chat preferences. Preferred cities and recent messages in the same conversation remain available. Settings still lets you view and forget saved preferences. Do not store secrets.
5. For integration tests set `$env:RUN_MONGO_TESTS='1'` in PowerShell and run `.\.venv\Scripts\python.exe -m unittest`. Tests use temporary test identities, mocked Claude and the configured MongoDB database. The Clerk public key service is simulated.

The React app calls GET /chats for titles and GET /chats/{id} for messages. Each response includes at most 12 turns. To retrieve the previous page, pass the oldest positive turn position as the before query parameter. POST /chat saves the question and answer after a successful model response. Only signed-in chat with `auto_memory: true` can read saved preferences into the prompt or save a model-selected quote. Settings uses GET /memories and DELETE /memories/{id}. These routes determine the user from the verified session.

The model can call `decline_request` for unrelated tasks or unsupported locations, including mixed-city requests. FastAPI checks each batch before running tools. A decline or unsupported forecast or bulletin city returns a short chat reply with three fixed city buttons. This skips the extra button-generation call. GET /weather/{city} still returns 422 for an unsupported city.
