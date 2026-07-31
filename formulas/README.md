# Manufacturing Formula Explainer

This folder contains the formula explainer project.

- `manufacturing-pattern-explainer.html` is the generated static page.
- `generateManufacturingPatternExplainer.cjs` is the live-DB generator used to rebuild the page.

To regenerate the page from the repository root:

```bash
node formulas/generateManufacturingPatternExplainer.cjs
```

The generator reads the repository `.env`, queries the live PostgreSQL data, and writes the updated page to `formulas/manufacturing-pattern-explainer.html`.
