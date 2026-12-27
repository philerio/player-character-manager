import { defineConfig, normalizePath, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";

// Cache small terrain and city overviews alongside other generated build files. Vite
// handles their asset URLs and revision hashes in both dev and production.
function terrainOverviews(): Plugin {
  const pending = new Map<string, Promise<string>>();
  return {
    name: "terrain-overviews",
    enforce: "pre",
    async resolveId(source, importer) {
      const cities = source.endsWith("/cities.png?overview");
      const capital = source.endsWith("/capital.png?overview");
      if (
        !cities &&
        !capital &&
        !/\/terrain-[1-4]\.webp\?overview$/.test(source)
      )
        return;
      const [width, height, quality] = cities
        ? [648, 216, 95]
        : capital
          ? [256, 256, 95]
          : [432, 432, 84];
      const file = await this.resolve(source.split("?")[0], importer, {
        skipSelf: true,
      });
      if (!file) return;
      this.addWatchFile(file.id);
      const bytes = await readFile(file.id);
      const key = createHash("sha256")
        .update([width, height, quality].join("-"))
        .update(bytes)
        .digest("hex")
        .slice(0, 16);
      if (!pending.has(key)) {
        pending.set(
          key,
          (async () => {
            const { default: sharp } = await import("sharp");
            const dir = join(
              process.cwd(),
              "node_modules",
              ".cache",
              "map-overviews",
            );
            await mkdir(dir, { recursive: true });
            const target = join(dir, "overview-" + key + ".webp");
            const image = await sharp(bytes)
              .resize(width, height)
              .webp({ quality })
              .toBuffer();
            await writeFile(target, image);
            return normalizePath(target);
          })(),
        );
      }
      return pending.get(key);
    },
  };
}

const local = { host: "127.0.0.1", port: 5174, strictPort: true };
export default defineConfig(({ mode }) => ({
  plugins: [terrainOverviews(), react()],
  envDir: false,
  server: {
    ...local,
    // Windows can report a file change between truncation and the final write.
    // Give the editor time to finish before Vite caches an empty module.
    watch: {
      awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 30 },
    },
  },
  preview: local,
  build: {
    rolldownOptions: {
      output: {
        // Keep the shared startup code together without pulling feature-only
        // dependencies into the wallet. The API awaits the demo adapter, so
        // modules used by both must be ready before the API initializes.
        codeSplitting: {
          groups: [
            // Avoid a separate HTTP response for each tiny shared icon or
            // date helper when opening the wallet or Command Center.
            {
              name: "wallet-icons",
              test: /lucide-react[/\\].*[/\\]icons[/\\](coins|plus|scroll-text|trash-2|upload)\.js$/,
              priority: 2,
              includeDependenciesRecursively: false,
            },
            {
              name: "navigation-icons",
              test: /lucide-react[/\\].*[/\\]icons[/\\](arrow-right|refresh-cw)\.js$/,
              priority: 2,
              includeDependenciesRecursively: false,
            },
            {
              // DM Home always needs these small entry points together.
              // Keep their editors, ledgers and diagnostic results lazy.
              name: "dm-tools",
              test: /[/\\]src[/\\]components[/\\](Advancement|FinancialOversight|BackendStatus)\.tsx$/,
              priority: 2,
              includeDependenciesRecursively: false,
            },
            {
              name: "dm-dates",
              test: /[/\\](shared[/\\](upcomingDates|eventTiming)|src[/\\]app[/\\]services[/\\]commandCenter)\.ts$/,
              priority: 2,
              includeDependenciesRecursively: false,
            },
            {
              name: "runtime",
              test: /[/\\](app[/\\](storage|territoryRules)|shared[/\\](characterSheet|availability|characterClasses))\.ts$/,
              priority: 1,
            },
            { name: "shared", tags: ["$initial"], minShareCount: 2 },
          ],
        },
      },
    },
  },
  define: {
    "import.meta.env.VITE_DATABASE_WALLET": JSON.stringify("true"),
    "import.meta.env.VITE_API_BACKEND": JSON.stringify("d1"),
    "import.meta.env.VITE_API_URL": JSON.stringify("http://127.0.0.1:8788"),
    "import.meta.env.VITE_DEMO_MODE": JSON.stringify(String(mode === "demo")),
    "import.meta.env.VITE_APPS_SCRIPT_URL": JSON.stringify(""),
    "import.meta.env.VITE_PCM_ACCESS_KEY": JSON.stringify(""),
  },
}));
