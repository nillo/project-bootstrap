---
description: Plan and verify changes in a Next.js project. Use when work touches routing, rendering, server actions, middleware, metadata, or Next.js configuration.
---

# Next.js Change Guide

Before editing, identify whether the affected route uses the App Router, Pages Router, or both. Check nearby files for the project's established data-fetching, caching, and styling patterns.

For client/server boundaries:

- Add `"use client"` only when browser-only state, effects, or event handlers are required.
- Keep secrets, database access, and filesystem access in server-only code.
- Review imported modules before moving code across the boundary.

For verification, prefer the project's existing checks first. If behavior is route-level, run or describe a focused browser/runtime check in addition to static tests.
