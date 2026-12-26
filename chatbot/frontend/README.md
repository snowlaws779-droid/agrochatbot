# AgroChatbot frontend

For live chat, start [FastAPI](../backend/README.md) first. Run `npm ci` in this folder on a fresh checkout. Live chat uses model credits. For free scripted replies, open http://localhost:5173/?demo after starting Vite. Only the demo and development catalogue use fictional weather.

Locally, the browser calls FastAPI on port 8000 by default. On Vercel it calls the same site under `/api`.

- `npm run dev` starts it at http://localhost:5173
- `npm test` runs the tests
- `npm run build` checks the types and builds `dist`
- Open `http://localhost:5173/#catalogue` during development to inspect component examples. The production build and `npm run preview` keep interactive replies but omit the catalogue page.

## Words

- **Reply**: what the model writes, as markdown plus catalogue tags.
- **Catalogue**: the list of tags the model may use, and the rules for each.
- **Compiler**: reads a reply, repairs its structure, skips what is not allowed. It never runs the reply.
- **Part**: a tag that only works inside another one, such as `Tab` in `Tabs`.
- **Factor**: temperature, humidity, precipitation chance or rainfall amount.

## Where things are

| File | Holds |
|---|---|
| `src/App.tsx` | Page layout, menu and past chats |
| `src/chat/ChatScreen.tsx`, `MessageBox.tsx` | The conversation and the text box |
| `src/chat/api.ts` | Sends the chat ID and session token for signed-in users or recent history for temporary local chats |
| `src/chat/suggest.ts`, `MessageBox.tsx` | Offers a question above the text box. Tab sends it and Escape dismisses it |
| `src/chat/useUsage.ts`, `Usage.tsx` | Fetches and displays the signed-in account’s remaining daily budget |
| `src/catalog/components/weather.tsx` | Compares one IST hour across dates using the forecast attached to the answer |
| `src/chat/useChats.ts` | The list of chats and sending a message |
| `src/chat/sampleAssistant.ts` | Prepared replies for ?demo only |
| `src/catalog/catalog.ts` | The catalogue |
| `src/catalog/components/` | The component behind each tag |
| `src/catalog/Reply.tsx` | Shows a compiled reply |
| `src/catalog/CatalogPage.tsx`, `examples.ts` | The catalogue page |
| `src/compiler/` | The compiler and its tests |
| `src/weather/forecast.ts` | Shared weather types and offline examples |
| `src/weather/factors.ts` | Name, unit and colour of each factor |
| `src/components/ui/` | shadcn/ui building blocks |

## Adding a component

1. Add its entry in `catalog.ts`.
2. Write the component in `components/` and list it in `Reply.tsx`.
3. Add an example in `examples.ts`. TypeScript reports an error if step 2 or 3 is missing.
4. Run `node export-catalog.mjs` to refresh the backend’s copy of the catalogue.

## Preferred cities

Accounts without saved cities choose one to three of Bangalore, Hyderabad and Delhi. Settings lets them edit the same list. FastAPI reads and saves the list in MongoDB through authenticated GET and PUT requests to `/preferences/cities`. After sign-in, React fetches `{"user_cities": ["Delhi", "Bangalore"]}` separately from authentication. The city names are keys into the shared forecast cache. The model uses the city named in the question first, then the active conversation, a relevant recurring memory and finally the saved cities. If a single-site question still has several possible answers, it asks which city. A one-off question about Delhi leaves the saved cities unchanged. The offline demo skips onboarding.
