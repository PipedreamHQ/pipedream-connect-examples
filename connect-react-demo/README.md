# Pipedream Components Demo (React)

This app is published at [https://pipedream.com/connect/demo](https://pipedream.com/connect/demo). Read below to run it locally.

## Clone this Next.js demo app

```sh
git clone https://github.com/PipedreamHQ/pipedream-connect-examples.git
cd connect-react-demo
```

## Install dependencies

```sh
pnpm install
```

## Create necessary Pipedream resources

1. A [Pipedream account](https://pipedream.com) and [workspace](https://pipedream.com/docs/workspaces)
2. A [Pipedream API OAuth client](https://pipedream.com/docs/rest-api/auth#creating-an-oauth-client)
3. Your [project's ID](https://pipedream.com/docs/projects#finding-your-projects-id)

## Set your environment variables

Copy the `.env.example` file to `.env.local` and fill in the values.

```
cp .env.example .env.local
```

## How the demo calls the Connect API

The browser holds as little access as possible:

| Call | Where it runs | Credential |
|---|---|---|
| Connect an account (`connectAccount`) | Browser (Connect iframe) | Connect token: `connect:accounts:write`, 10-minute TTL, minted on click |
| connect-react data: list/fetch apps and components, configure props, reload props, list accounts | Server proxy, `app/api/pipedream/[...path]/route.ts` | Server OAuth token |
| Run actions, deploy triggers, Connect proxy | Server actions, `app/actions/backendClient.ts` | Server OAuth token |

The proxy allows only the endpoints connect-react needs, and refuses all others.
The server takes the external user ID from a signed, httpOnly session cookie, never from the browser.
The session ends after 1 hour without use, or 24 hours after it starts, and the proxy accepts only same-origin requests.
A GitHub Action (`.github/workflows/cleanup-connect-react-demo-users.yml`) runs `scripts/cleanup-demo-users.mjs` hourly. It deletes `demo-<uuid>` external users created more than 25 hours ago, with their connected accounts.
In your app, take it from your auth session.
Token scopes and TTLs are in `lib/connect-token.ts`.

Your OAuth client must have `connect:tokens:create` and every scope the server uses, including the scopes it puts on Connect tokens.

## Run the app

```sh
pnpm dev
```

## How to test @pipedream/connect-react changes with this app

clone this repo as well as the the repo that contains connect-react (pipedream).
Make sure the two repos are cloned in the same parent directory

```sh
git clone https://github.com/PipedreamHQ/pipedream-connect-examples.git
git clone https://github.com/PipedreamHQ/pipedream.git
```

Install dependencies and build connect-react. Using watch will rebuild the package when changes are detected.

```sh
cd pipedream/packages/connect-react
pnpm install
pnpm watch
```

In a separate tab install dependencies and run the demo app. Be sure to set the correct values in .env.local

```sh
cd pipedream-connect-examples/connect-react-demo
cp .env.example .env.local
make connect-react-dev
```

Changes made in connect-react will not be automatically loaded by the app. To pick them up you'll need to restart `make connect-react-dev`

A change like the following is an easy way to check that your connect-react changes have been picked up (all app names will be prefixed with 'hello world!'

```sh
diff --git a/packages/connect-react/src/components/SelectApp.tsx b/packages/connect-react/src/components/SelectApp.tsx
index 61fe7bd27..a9378297d 100644
--- a/packages/connect-react/src/components/SelectApp.tsx
+++ b/packages/connect-react/src/components/SelectApp.tsx
@@ -48,7 +48,7 @@ export function SelectApp({
               />
               <span style={{
                 whiteSpace: "nowrap",
-              }}>{optionProps.data.name}</span>
+              }}>hello world!{optionProps.data.name}</span>
             </div>
           </Option>
         ),
```
