# Next.js Project Notes

Use these checks when working in a Next.js repository:

- Check whether the project uses the App Router, Pages Router, or both before changing routing code.
- Keep server-only code out of client components.
- Verify route handlers, middleware, and server actions with focused tests or local runtime checks when the change affects request behavior.
- Prefer existing project conventions for data fetching, caching, metadata, and styling.
