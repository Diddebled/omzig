# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner (a student) studying their own material on a laptop, and their friends on the same Wi-Fi who open Omzig on their phones. Friends make and study their own decks, share them, and join live quiz games hosted from any device. Nobody installs anything or makes an account: a device picks a nickname.

## Product Purpose

Drop in study material (pasted text, PDF, .txt/.md, photos, a web page URL) and get an AI-written quiz deck, then study it with spaced repetition and game mechanics (XP, combos, streaks), or play it live with friends Kahoot-style. Success is that studying feels like a game you want to come back to.

## Positioning

A personal, self-hosted parody of Gizmo (gizmo.ai). It deliberately copies Gizmo's features and feel for satire. It runs on the owner's laptop, uses a cheap shared AI balance (DeepSeek Flash), and works over LAN with no cloud.

## Operating Context

- One Node process on the host laptop. Phones join at `http://<laptop-ip>:3000`, often from a QR code on the host screen.
- Phones are the main screen for friends; the laptop is the host screen in games and the admin's console.
- Internet use is kept low: only AI calls leave the network. Fonts and assets are bundled.
- A shared prepaid AI balance (about $5) is spent by everyone, with per-device daily limits that the admin watches.

## Capabilities and Constraints

- Question types: multiple choice, true/false, fill-in-the-blank, short answer, each with an explanation and source quote.
- Review mode (FSRS, at most 20 new cards a day) and Quiz mode (practice, infinite hearts).
- XP: 10 per correct answer, combo +2 per answer in a row (capped at +10), level from total XP, daily streak.
- Decks are Private, shared with chosen friends, or shared with Everyone. Friend requests by nickname. Friends leaderboard.
- Admin unlocks with `ADMIN_PASSWORD` on any device and sees decks, devices, recovery codes and AI usage and spend.
- Multiplayer: Race and Survival, 500 + up to 500 points for speed, server-held answers and timer.
- Short answers fall back to self-grading when AI is unavailable.

## Brand Commitments

- Name: Omzig. Icon: the owner's pixel-art creature (`public/favicon.png`), always rendered pixel-crisp.
- Look: as close to Gizmo as possible, for satire (owner's words: "Make it almost like Gizmo, it's for satire since this is literally a personal ripoff of gizmo"). Omzig keeps its own name, icon and copy and does not reuse Gizmo's logo or artwork.
- Copy may riff on Gizmo's ("Get addicted to Omzig").

## Evidence on Hand

- A sample deck ("Formation of Earth") from `scripts/seed.ts`.
- Reference screenshots of gizmo.ai taken 2026-12-02.
- No testimonials, user counts or claims exist; none should be invented.

## Product Principles

- Studying should feel like a game: immediate feedback, visible progress, small celebrations.
- Phones first for players: every player screen works one-handed at 390px wide.
- Cheap and local: no accounts, no cloud, AI only where it earns its cost.
- Honest limits: when AI is unavailable or capped, say why and offer a way to keep going.
