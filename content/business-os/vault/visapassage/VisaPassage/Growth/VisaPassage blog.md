# VisaPassage blog

The blog of [[VisaPassage]]: one store of posts behind three doors. Details: `web/docs/BLOG.md`.

1. **Public blog**: `/blog` with language and tag filters, and one page per post, with RSS. → [[VisaPassage website]]
2. **Admin manager**: a list and an editor with live preview, in the product's admin. → [[VisaPassage admin console]]
3. **Automation API**: token-protected endpoints that receive finished posts.

- **Who writes**: the AI writing pipeline runs in [[n8n]], outside the repository. The endpoints only receive finished content: the codebase holds no AI calls. → [[VisaPassage working rules]]
- **Format**: Markdown with tables and inline images. Raw HTML is dropped.
- **Languages**: each post has its own language; a translation keeps the same address where possible. → [[VisaPassage languages]]
- **After publishing**: the post is queued for the Telegram channel. → [[VisaPassage Telegram channel pipeline]]
- **Offers inside posts**: a post can carry partner links by shortcode. → [[VisaPassage advertising and affiliate]]
- **For search**: posts are in the sitemap with article markup. → [[VisaPassage SEO and AI surfaces]]

This is not the Business OS blog editor: that one serves Physics.explained. VisaPassage posts are managed in the product's own admin.
