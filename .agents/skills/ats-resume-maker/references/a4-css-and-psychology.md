# ATS Resume Maker — A4 CSS Geometry, F-Scan & JSX Reference

> Reference file for `ats-resume-maker`. Loaded on demand only.

## 1. 6-Second Recruiter F-Scan Model
1. **Top → Right:** Full Name + Style B target headline (`< 0.8s` role match).
2. **Down Left:** Section headers (Skills, Projects, Simulations, Education).
3. **Across Left:** First 4 words of each bullet (concrete verb + impact).
4. **Right:** Brand halo & quantified metrics.
- **Instant Kill Switches:** >3-line paragraphs, `"Responsible for..."`, zero metrics in top 3 bullets, comma-list tech summaries, underlined/blue 1990s links, `"Engineer"` title on BCA resume, consumer job-search framing.

## 2. `.ats-a4-sheet` CSS (`Stride/src/app/globals.css`)
```css
.ats-a4-sheet {
  width: 210mm;
  height: 297mm;
  min-height: 297mm;
  max-height: 297mm;
  padding: 7.5mm 9.0mm 6.5mm;
  background: #ffffff;
  color: #111827;
  font-family: var(--font-inter), Arial, Helvetica, sans-serif;
  font-size: 8.5pt;
  line-height: 1.29;
  overflow: hidden;
  box-sizing: border-box;
}
```

## 3. 4-Tier Vertical Spacing Rhythm
| Tier | Scope | Value |
| :--- | :--- | :--- |
| Font Floor | Body & Bullets | `8.5pt` (`h1` `17.0pt`, Headline `9.5pt`, Contact `8.3pt`, `h2` `9.6pt`, `h3` `9.0pt`) |
| Tier 1 | Intra-line | `1.29` (bullets), `1.32` (summary), `1.28` (skills) |
| Tier 2 | Inter-bullet | `li { margin-bottom: 1.5pt; }`, `.ats-skill-row { margin-bottom: 1.6pt; }` |
| Tier 3 | Inter-entity | `margin-top: 3.6pt` between Projects / Simulations |
| Tier 4 | Section Divider | `hr { margin: 3.2pt 0 2.2pt; }`, `h2 { margin-bottom: 1.6pt; }` |

## 4. Two-Column Flexbox Hanging Indent
```tsx
<div className="ats-skill-row" style={{ display: "flex", alignItems: "flex-start", fontSize: "8.5pt", lineHeight: "1.28", marginBottom: "1.6pt" }}>
  <span style={{ width: "10pt", flexShrink: 0, fontWeight: 700, color: "#0f172a", userSelect: "none" }}>•</span>
  <div style={{ flex: 1, minWidth: 0 }}>
    <b>{s.categoryName}:</b> {s.skillsText}
  </div>
</div>
```
- Right-hand link container: `whiteSpace: "nowrap"`, `flexShrink: 0`, neutral separator pipe `color: #94a3b8`.
