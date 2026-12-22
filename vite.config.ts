import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { feedPlugin } from './server/feedPlugin';
import { recsPlugin } from './server/recsPlugin';
import { explorePlugin } from './server/explorePlugin';
import { storyPlugin } from './server/storyPlugin';

export default defineConfig({
  // Local backend: /api/feeds fetches RSS for the briefing; /api/recommendations calls Claude
  // with ANTHROPIC_API_KEY from .env (the key never reaches the browser); /api/explore fetches
  // papers, encyclopedia entries, books and podcasts for a concept's Explore page; /api/story ranks
  // global stories for the Story of the Day (weights in server/storyConfig.ts).
  plugins: [react(), feedPlugin(), recsPlugin(), explorePlugin(), storyPlugin()],
  server: { host: true, port: 5173 },
  // The word/concept bank is bundled in; a single ~500 kB chunk is fine for a local app.
  build: { chunkSizeWarningLimit: 1200 },
});
