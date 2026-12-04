/**
 * The fixtures each bridge suite runs against. Each entry reproduces the tree
 * and daemon state the suite was written for: the same files with the same
 * contents, tracked as a source (or browsed) before the suite starts, and the
 * same bridge config keys under the same file name.
 */

import {mkdir, writeFile} from 'fs/promises';
import {dirname, join} from 'path';
import type {TestDaemon} from './daemon';

export interface SuiteContext {
	/** The suite's temporary root; fixtures live beside the daemon's data. */
	root: string;
	daemon: TestDaemon;
	libraryId: string;
	deviceSlug: string;
}

export interface Suite {
	name: string;
	/** Test file, relative to tests/integration. */
	file: string;
	/** Bridge config file name, written into the suite's root. */
	configName: string;
	/** Builds the fixtures and returns the suite-specific config keys. */
	setup(ctx: SuiteContext): Promise<Record<string, string>>;
}

/** Creates each directory, then writes each file, creating parents as needed. */
async function fixture(
	base: string,
	dirs: string[],
	files: Record<string, string>
): Promise<void> {
	await mkdir(base, {recursive: true});
	for (const dir of dirs) await mkdir(join(base, dir), {recursive: true});
	for (const [path, content] of Object.entries(files)) {
		await mkdir(dirname(join(base, path)), {recursive: true});
		await writeFile(join(base, path), content);
	}
}

async function trackedSource(
	ctx: SuiteContext,
	name: string,
	dirs: string[],
	files: Record<string, string>
): Promise<string> {
	const path = join(ctx.root, name);
	await fixture(path, dirs, files);
	await ctx.daemon.track(path);
	return path;
}

function bulkFiles(): Record<string, string> {
	const files: Record<string, string> = {};
	for (let i = 1; i <= 20; i++) {
		const n = String(i).padStart(2, '0');
		if (i <= 10) {
			files[`bulk_test/file${n}.txt`] = `Content of file ${i}`;
		} else {
			// Larger files, so content identification has something to identify
			files[`bulk_test/file${n}.md`] =
				`# File ${i}\n${'Lorem ipsum dolor sit amet. '.repeat(100)}`;
		}
	}
	files['root_file1.md'] = '# Root file';
	files['root_file2.rs'] = 'fn main() {}';
	return files;
}

export const SUITES: Suite[] = [
	{
		name: 'file-moves',
		file: 'useNormalizedQuery.test.ts',
		configName: 'typescript_bridge_config.json',
		async setup(ctx) {
			const source = await trackedSource(
				ctx,
				'test_moves',
				['folder_a', 'folder_b'],
				{
					'folder_a/file1.txt': 'Content 1',
					'folder_a/file2.rs': 'fn main() {}',
					'folder_b/file3.md': '# Docs'
				}
			);
			return {source_path: source};
		}
	},
	{
		name: 'folder-rename',
		file: 'useNormalizedQuery.folder-rename.test.ts',
		configName: 'typescript_bridge_config.json',
		async setup(ctx) {
			const source = await trackedSource(
				ctx,
				'test_renames',
				['original_folder'],
				{
					'original_folder/file1.txt': 'Content 1',
					'original_folder/file2.rs': 'fn main() {}',
					'original_folder/nested/file3.md': '# Docs'
				}
			);
			return {source_path: source};
		}
	},
	{
		name: 'bulk-moves',
		file: 'useNormalizedQuery.bulk-moves.test.ts',
		configName: 'typescript_bridge_config.json',
		async setup(ctx) {
			const source = await trackedSource(
				ctx,
				'test_bulk',
				['bulk_test'],
				bulkFiles()
			);
			// The suite depends on files carrying a content identity, which
			// tracking queues behind the walk.
			await ctx.daemon.waitForJobsSettled(
				ctx.libraryId,
				'content_identity'
			);
			return {source_path: source};
		}
	},
	{
		name: 'file-delete',
		file: 'useNormalizedQuery.file-delete.test.ts',
		configName: 'typescript_bridge_config.json',
		async setup(ctx) {
			const source = await trackedSource(
				ctx,
				'test_deletes',
				['delete_test'],
				{
					'delete_test/file1.txt': 'Content 1',
					'delete_test/file2.rs': 'fn main() {}',
					'delete_test/file3.md': '# Docs',
					'delete_test/file4.json': '{"data": "test"}',
					'delete_test/file5.txt': 'Extra file'
				}
			);
			return {source_path: source};
		}
	},
	{
		name: 'search',
		file: 'search.test.ts',
		configName: 'typescript_search_bridge_config.json',
		async setup(ctx) {
			const source = await trackedSource(
				ctx,
				'search_source',
				['documents', 'images', 'code'],
				{
					'documents/report.txt': 'Annual report content',
					'documents/notes.md': 'Meeting notes about the project',
					'images/photo.jpg': 'fake jpg data',
					'images/screenshot.png': 'fake png data',
					'code/main.rs': 'fn main() { println!("test"); }',
					'code/lib.rs': 'pub fn test() {}'
				}
			);
			const browsed = join(ctx.root, 'search_browsed');
			const browsedFiles = {
				'tutorial_video.mp4': 'fake video data',
				'demo_presentation.mov': 'fake mov data',
				'song_audio.mp3': 'fake audio data',
				'readme_text.txt': 'This is the browsed test directory'
			};
			await fixture(browsed, [], browsedFiles);
			await ctx.daemon.browse(
				ctx.libraryId,
				ctx.deviceSlug,
				browsed,
				Object.keys(browsedFiles).length
			);
			return {source_path: source, browsed_dir_path: browsed};
		}
	},
	{
		name: 'browse-streaming',
		file: 'browse-streaming.test.ts',
		configName: 'browse_bridge_config.json',
		async setup(ctx) {
			// Left unbrowsed: the suite's first listing is what dispatches the walk.
			const browsed = join(ctx.root, 'browsed');
			await fixture(browsed, ['subfolder'], {
				'document.txt': 'Hello world',
				'photo.jpg': 'fake jpeg data',
				'notes.md': '# Notes',
				'script.rs': 'fn main() {}',
				'data.json': '{"key": "value"}',
				'subfolder/nested.txt': 'nested'
			});
			return {browsed_dir_path: browsed};
		}
	}
];
