# Physics dictionary and physicists

The reference side of [[Physics.explained]].

- **Dictionary**: about 570 terms. Some have a full article.
- **Physicists**: about 190 profiles.
- **Equations**: an index of equations, in English only.
- **Where the rows live**: only in the database. There is no source file in the repository: edit the rows, then deploy. → [[Physics Supabase]]
- **Full term articles** are TypeScript files in `lib/content/term-articles/`, published with `pnpm content:publish-term-articles`. A full run can hit the database's time limit: publish changed articles one at a time with `--only <slug>`.
- **Writing rules and progress**: `docs/dictionary-articles.md`, `docs/dictionary-status.md`, `docs/physicist-articles.md` and `docs/physicists-status.md` in the physics repository.
- **On pages**: terms show as hover cards in topic text, and answers of the tutor cite them. → [[Physics Ask tutor and limits]]
- **For assistants**: terms, physicists, equations and constants can be read through the connector. → [[Physics connector for Claude and ChatGPT]]

These pages are built ahead of time like topic pages, so a changed row shows on the website only after a deploy; the app shows it at once. → [[Physics deploy and servers]], [[Physics content model and corrections]]
