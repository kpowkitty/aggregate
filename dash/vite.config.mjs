/**
	* Builds the React page from client/ into dist/.
	* @file /vite.config.mjs
	*/
import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// a plain import would be bundled by Vite, which breaks the server's config
const config = createRequire(import.meta.url)('./config.js');

export default defineConfig({
	root: 'client',
	plugins: [react()],
	build: { outDir: '../dist', emptyOutDir: true },
	// npm run dev:client serves the page itself, and passes API calls on
	server: { proxy: { '/api': `http://localhost:${config.PORT}` } },
});

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
