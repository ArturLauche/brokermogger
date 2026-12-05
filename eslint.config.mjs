import { defineConfig, globalIgnores } from "eslint/config";
import next from "@next/eslint-plugin-next";
import importX from "eslint-plugin-import-x";
import jsxA11y from "eslint-plugin-jsx-a11y-x";
import reactDom from "eslint-plugin-react-dom";
import hooks from "eslint-plugin-react-hooks";
import reactJsx from "eslint-plugin-react-jsx";
import reactX from "eslint-plugin-react-x";
import globals from "globals";
import tseslint from "typescript-eslint";

const sourceFiles = ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"];

const reactSyntax = [
  {
    selector: `JSXText[raw=/['">}]/]`,
    message: "Escape punctuation in JSX text or put it in a string expression.",
  },
  {
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.object.type='ThisExpression'][callee.property.name='isMounted']",
    message: "Do not use the removed React isMounted API.",
  },
  {
    selector: "JSXAttribute[name.name='ref'] > Literal[value=/./]",
    message: "Use a ref object or callback instead of a string ref.",
  },
  {
    selector:
      "ImportDeclaration[source.value='react-dom/server'] > ImportSpecifier[imported.name='renderToNodeStream'], MemberExpression[object.name='ReactDOMServer'][property.name='renderToNodeStream']",
    message:
      "Use renderToPipeableStream instead of the deprecated renderToNodeStream API.",
  },
  {
    selector:
      "ImportDeclaration[source.value='react-dom'] > ImportSpecifier[imported.name=/^(render|hydrate|unmountComponentAtNode|findDOMNode)$/], MemberExpression[object.name='ReactDOM'][property.name=/^(render|hydrate|unmountComponentAtNode|findDOMNode)$/]",
    message: "Use the React 19 root APIs or a ref instead of the removed ReactDOM API.",
  },
];

/**
 * Architectural guard rails that are enforced by the linter:
 *
 *  1. The raw Prisma client may only be imported inside `lib/db`, the worker
 *     bootstrap, seeds and tests. Everything else goes through the
 *     ActorContext aware repositories so that authorization cannot be skipped.
 *  2. `process.env` may only be read in `lib/config/env.ts` and in build or
 *     script entry points. Application code uses the validated `env` object.
 *  3. `console` is reserved for scripts. Application code uses the structured
 *     logger so that redaction is always applied.
 */
const eslintConfig = defineConfig([
  {
    name: "brokermogger/framework",
    files: sourceFiles,
    extends: [next.configs["core-web-vitals"], hooks.configs.flat.recommended],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: {
      "import-x": importX,
      "jsx-a11y": jsxA11y,
      "react-dom": reactDom,
      "react-jsx": reactJsx,
      "react-x": reactX,
    },
    rules: {
      "import-x/no-anonymous-default-export": "warn",
      "jsx-a11y/alt-text": ["warn", { elements: ["img"], img: ["Image"] }],
      "jsx-a11y/aria-props": "warn",
      "jsx-a11y/aria-proptypes": "warn",
      "jsx-a11y/aria-unsupported-elements": "warn",
      "jsx-a11y/role-has-required-aria-props": "warn",
      "jsx-a11y/role-supports-aria-props": "warn",
      "react-dom/no-dangerously-set-innerhtml-with-children": "error",
      "react-dom/no-find-dom-node": "error",
      "react-dom/no-hydrate": "error",
      "react-dom/no-render": "error",
      "react-dom/no-render-return-value": "error",
      "react-jsx/no-children-prop": "error",
      "react-jsx/no-comment-textnodes": "error",
      "react-x/no-component-will-mount": "error",
      "react-x/no-component-will-receive-props": "error",
      "react-x/no-component-will-update": "error",
      "react-x/no-direct-mutation-state": "error",
      "react-x/no-missing-component-display-name": "error",
      "react-x/no-missing-key": "error",
    },
  },
  ...tseslint.configs.recommended,
  {
    rules: { "@typescript-eslint/no-unused-expressions": "warn" },
  },
  globalIgnores([
    ".tmp/**",
    ".next/**",
    "out/**",
    "build/**",
    "dist-worker/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "node_modules/**",
    "next-env.d.ts",
  ]),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "smart"],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/db/client",
              message:
                "Import repositories from @/lib/db/repositories instead. Direct Prisma access bypasses ActorContext authorization.",
            },
            {
              name: "@prisma/client",
              importNames: ["PrismaClient"],
              message:
                "Use the shared client from lib/db/client.ts inside lib/db only. Types and enums may be imported freely.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        ...reactSyntax,
        {
          selector:
            "MemberExpression[object.object.name='process'][object.property.name='env']",
          message:
            "Read configuration from @/lib/config/env instead of process.env so that every variable is validated.",
        },
        {
          selector: "MemberExpression[object.name='process'][property.name='env']",
          message:
            "Read configuration from @/lib/config/env instead of process.env so that every variable is validated.",
        },
      ],
    },
  },
  {
    files: [
      "lib/db/**/*.ts",
      "workers/**/*.ts",
      "prisma/**/*.ts",
      "scripts/**/*.ts",
      "tests/**/*.ts",
      "tests/**/*.tsx",
      "e2e/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    files: ["lib/**/*.ts"],
    ignores: [
      // NextAuth v5 needs request-scoped Next.js APIs. Only these two files
      // import `next/*`; moving them would break session guards. See
      // lib/auth/requestContext.ts and lib/auth/guards.ts.
      "lib/auth/requestContext.ts",
      "lib/auth/guards.ts",
      "lib/db/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/db/client",
              message:
                "Import repositories from @/lib/db/repositories instead. Direct Prisma access bypasses ActorContext authorization.",
            },
            {
              name: "@prisma/client",
              importNames: ["PrismaClient"],
              message:
                "Use the shared client from lib/db/client.ts inside lib/db only. Types and enums may be imported freely.",
            },
            {
              name: "next",
              message:
                "Domain logic in lib/** must not import Next.js. Keep framework adapters in app/** or the two NextAuth files in lib/auth.",
            },
          ],
          patterns: [
            {
              group: ["next/*", "next/dist/*", "@/app", "@/app/*"],
              message:
                "Domain logic in lib/** must not import Next.js or app/**. Keep framework adapters in app/** or the two NextAuth files in lib/auth.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "lib/config/env.ts",
      "next.config.ts",
      "vitest.config.mts",
      "playwright.config.ts",
      "prisma/**/*.ts",
      "scripts/**/*.ts",
      "workers/**/*.ts",
      "tests/**/*.ts",
      "e2e/**/*.ts",
      "instrumentation.ts",
    ],
    rules: {
      "no-restricted-syntax": ["error", ...reactSyntax],
      "no-console": "off",
    },
  },
]);

export default eslintConfig;
