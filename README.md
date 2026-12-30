# Skill Share PDX

An invite-only site where people list skills they can teach, search by area, and message each other in the chat app they already use. Plain HTML, CSS and JavaScript with no framework, backed by Supabase.

## Working on it

- `npm ci`, then `npm start` opens a preview at http://localhost:8000 with made-up people. `js/config.js` stays blank for this.
- `npm run build` writes the live site to `dist/`, using `live/config.js`. The key there is a publishable one, meant to be public. Never put a Supabase secret key in this repository.

## Tests

`npm test` runs everything. GitHub runs it on every pull request and on `main`.

- `npm run test:rules` checks who can see and change what, in a Postgres database. It needs `psql` and a local server, set through `PGHOST`, `PGUSER` and so on.
- `npm run test:browser` clicks through the preview and the built site in Chrome. The built site gets canned answers, so this doesn't test Supabase itself.

## Publishing

Cloudflare builds and publishes `main` to the Worker named in `wrangler.jsonc`. That name sets the workers.dev address, so don't change it. Cloudflare doesn't wait for the GitHub tests: merge only when they pass.

Database changes are not published automatically. Run them in Supabase's SQL editor, and update `supabase/schema.sql` to match.

## Setup from scratch

1. Create a Supabase project. Run `supabase/schema.sql` in its SQL editor, then add yourself, using your Supabase account email:
   `insert into public.invites (email, is_admin) values ('you@example.com', true);`
2. Under Authentication > Hooks, add a **Before User Created** hook using the Postgres function `public.only_invited`. It stops uninvited addresses from creating accounts or getting email.
3. Put the project URL and publishable key in `live/config.js`, and publish the site.
4. Set Authentication > URL Configuration > Site URL to the site's address.
5. Supabase's built-in email reaches only your Supabase team. Before inviting anyone, connect an email service under Authentication > SMTP, and check that the **Magic link or OTP** and **Confirm sign up** templates show `{{ .Token }}`.
6. Leave "Confirm email" on and anonymous sign-ins off. Check that an uninvited address gets no email.

## How access works

The `invites` table is the only thing that grants access, and every database rule checks it on each request. Removing an invite cuts that person off at once and deletes their profile and skills. Only admins can invite; admins are added in the SQL editor.
