# Physics Train problems

Train is the practice side of [[Physics.explained]]: step-by-step problems with answer checking.

- **Where problems are defined**: `lib/problems/<branch>/` in the physics repository.
- **Publishing**: `pnpm content:publish-problems`. It has no dry run: it writes even with `--dry-run`. → [[Physics content model and corrections]]
- **Checking an answer**: each step is checked on the server; a wrong answer gets a diagnosis written by the AI model.
- **Photo upload**: a photographed problem is read and matched to the catalogue.
- **Progress**: solved problems are kept per account and erased with it. → [[Physics accounts and sign-in]]
- **In the app**: a starter set of exercises today; the full Train is planned for a later release. → [[Physics iOS app]]
- **Language**: English only.
- **Cost**: diagnoses and photo reading use the paid AI models; their cost is reported with the tutor's. → [[Physics Ask tutor and limits]], [[Physics Business OS reporting]]

Routes: `problems/[id]/check`, `problems/ocr`, `train/progress`. → [[Physics web API]]
