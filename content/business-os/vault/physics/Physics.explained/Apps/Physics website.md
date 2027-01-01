# Physics website

The public site of [[Physics.explained]], https://physics.it.com. One Next.js 15 app serves the pages, the API routes and the server actions. Repo `/Volumes/RomanSSD/physics`.

- **Languages**: `en` and `he` (right to left) through next-intl; a page with no Hebrew is shown in English. `messages/ru/` is a leftover and is not loaded.
- **Reading**: landing, library, branch pages and topic pages. → [[Physics curriculum and branches]]
- **Reference**: dictionary, physicists, equations. → [[Physics dictionary and physicists]]
- **Doing**: playgrounds (`/play`) and practice (`/train`). → [[Physics figures and playgrounds]], [[Physics Train problems]]
- **Signed-in area**: Ask, dashboard, account, billing. → [[Physics Ask tutor and limits]], [[Physics accounts and sign-in]], [[Physics plans and billing]]
- **Welcome flow**: shown once after the first sign-in; the optional "About you" answers are edited later in the account.
- **Teaching exports**: handouts (`/handout`) and a presentation mode (`/present`).
- **News**: [[Physics blog]].
- **For assistants and search**: `/connect`, Markdown copies of every page, `llms.txt`. → [[Physics connector for Claude and ChatGPT]], [[Physics SEO and AI surfaces]]
- **Support**: the form at `/support`. → [[Physics support process]]
- **Legal**: Privacy, Terms, Cookies. Any tracking change must be matched there in both languages. → [[Physics analytics and consent]]

Pages are built ahead of time, so new text shows only after a deploy. → [[Physics deploy and servers]]. Routes behind the pages: [[Physics web API]].
