# Dion & Diana Family

A phone-friendly family website: dashboard, income and expenses, grocery list,
price scanner with running total, and receipts. Currency: RM. No build step.

## Try it on this computer

```powershell
node tools/serve.mjs
```

Open http://localhost:5173. With `js/config.js` left empty, it uses sample data
saved in that browser only.

## 1. Share data with Supabase (free plan)

1. Create an account and a new project at https://supabase.com (Singapore is the
   closest region to Malaysia).
2. **SQL Editor**: paste all of `supabase/schema.sql` and run it.
3. In the same editor, add your family's emails:
   ```sql
   insert into public.family_members (email) values
     ('parent@example.com'), ('child@example.com');
   ```
4. **Authentication > Users > Add user**: create an account (email and password,
   auto-confirmed) for each of those emails.
5. **Authentication** sign-in settings: turn **off** "Allow new users to sign up".
6. Copy the **Project URL** and the **publishable** (or `anon`) key into
   `js/config.js`. Never use the `secret` / `service_role` key.

Data typed while trying the app is not copied to Supabase.

A free project may be paused after about a week without use; restart it from the
Supabase dashboard.

## 2. Publish on GitHub Pages

1. Create a repository and put the contents of this folder at its root.
2. **Settings > Pages**: deploy from branch `main`, folder `/ (root)`.
3. Open the `https://<user>.github.io/<repo>/` address on each phone and use
   "Add to Home Screen".

The camera needs `https` (GitHub Pages provides it) or `localhost`.

## Using the scanner

Choose the item, tap **Open camera**, put the price inside the white box, tap
**Read price**, check the number, then **Add to total**. Reading happens on the
phone. Clear printed digits work best; small, curved or handwritten prices may
be misread, so you can always type the price instead. The first read needs
internet to download the reader.

## Checks

```powershell
node --test
```

## Releasing a change

Phones keep a copy of the site for up to 10 minutes. The `?v=` number on the
file links (in `index.html` and the `import` lines in `js/`) makes them fetch
the new files. When you change the site, raise that number everywhere, e.g.:

```powershell
(Get-ChildItem index.html, js/*.js) | ForEach-Object { (Get-Content $_ -Raw) -replace '\?v=\d+', '?v=6' | Set-Content $_ -NoNewline }
```
