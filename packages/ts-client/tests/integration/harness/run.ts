/**
 * Runs the ts-client bridge suites against real sd-daemon processes.
 *
 * Each suite gets a fresh temporary root holding its fixtures and a daemon
 * data directory. The runner starts the daemon, creates a library, builds the
 * suite's fixtures through the CLI, writes the bridge config the suite reads
 * from BRIDGE_CONFIG_PATH, runs it with bun test, and stops the daemon.
 *
 *   SD_BIN_DIR=/path/to/bins bun run test:bridge [suite ...]
 *
 * SD_DAEMON_BIN and SD_CLI_BIN name the binaries directly. SD_BRIDGE_TMPDIR
 * picks where the roots go, and SD_BRIDGE_KEEP=1 keeps them after a pass; a
 * failed suite always keeps its root so the daemon logs can be read.
 */

import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	realpath,
	rm,
	stat,
	writeFile
} from 'fs/promises';
import {homedir, tmpdir} from 'os';
import {join, resolve} from 'path';
import {resolveBinaries, TestDaemon} from './daemon';
import {SUITES, type Suite} from './suites';

const INTEGRATION_DIR = resolve(import.meta.dir, '..');
const REPO_ROOT = resolve(INTEGRATION_DIR, '../../../..');
const BUNFIG = join(INTEGRATION_DIR, 'bunfig.toml');

let current: TestDaemon | null = null;

function log(message: string) {
	console.log(`[bridge] ${message}`);
}

/** macOS delivers no FSEvents under its temp directory, so roots go under home there. */
function baseDir(): string {
	if (process.env.SD_BRIDGE_TMPDIR) return process.env.SD_BRIDGE_TMPDIR;
	return process.platform === 'darwin'
		? join(homedir(), '.sd-bridge-tests')
		: tmpdir();
}

async function newestLogTail(
	dir: string,
	lines: number
): Promise<string | null> {
	let newest: {path: string; mtime: number} | null = null;
	try {
		for (const name of await readdir(dir)) {
			const path = join(dir, name);
			const info = await stat(path);
			if (info.isFile() && (!newest || info.mtimeMs > newest.mtime)) {
				newest = {path, mtime: info.mtimeMs};
			}
		}
	} catch {
		return null;
	}
	if (!newest) return null;
	const text = await readFile(newest.path, 'utf-8');
	return `${newest.path}\n${text.split('\n').slice(-lines).join('\n')}`;
}

async function runSuite(
	suite: Suite,
	bins: ReturnType<typeof resolveBinaries>
): Promise<boolean> {
	const base = baseDir();
	await mkdir(base, {recursive: true});
	// The CLI canonicalizes tracked paths, so the fixtures use the canonical spelling too.
	const root = await realpath(
		await mkdtemp(join(base, `sd-bridge-${suite.name}-`))
	);
	const dataDir = join(root, 'data');
	await mkdir(dataDir, {recursive: true});

	let passed = false;
	let daemon: TestDaemon | null = null;
	try {
		daemon = await TestDaemon.start(bins, dataDir, `bridge-${suite.name}`);
		current = daemon;
		log(
			`${suite.name}: daemon instance ${daemon.instance} on ${daemon.socketAddr}`
		);

		const libraryId = await daemon.createLibrary(`${suite.name} Library`);
		const deviceSlug = await daemon.deviceSlug();
		const extras = await suite.setup({root, daemon, libraryId, deviceSlug});

		const config = {
			socket_addr: daemon.socketAddr,
			rpc_secret: await daemon.rpcSecret(),
			library_id: libraryId,
			device_slug: deviceSlug,
			...extras,
			test_data_path: root
		};
		const configPath = join(root, suite.configName);
		await writeFile(configPath, JSON.stringify(config, null, 2));
		log(`${suite.name}: fixtures ready, running ${suite.file}`);

		const proc = Bun.spawn(
			[
				process.execPath,
				'test',
				'--config',
				BUNFIG,
				join(INTEGRATION_DIR, suite.file)
			],
			{
				cwd: REPO_ROOT,
				env: {
					...process.env,
					BRIDGE_CONFIG_PATH: configPath,
					RUST_LOG: 'debug'
				},
				stdout: 'inherit',
				stderr: 'inherit',
				stdin: 'ignore'
			}
		);
		passed = (await proc.exited) === 0;
	} catch (error) {
		console.error(`[bridge] ${suite.name}: setup failed:`, error);
	} finally {
		await daemon?.stop();
		current = null;
	}

	if (!passed && daemon) {
		const tail = await newestLogTail(join(daemon.instanceDir, 'logs'), 80);
		if (tail)
			console.error(`[bridge] ${suite.name}: daemon log tail, ${tail}`);
	}
	if (passed && process.env.SD_BRIDGE_KEEP !== '1') {
		await rm(root, {recursive: true, force: true});
	} else {
		log(`${suite.name}: kept ${root}`);
	}
	return passed;
}

async function main() {
	const args = process.argv.slice(2);
	if (args.includes('--list')) {
		for (const suite of SUITES) console.log(`${suite.name}\t${suite.file}`);
		return;
	}
	const unknown = args.filter(
		(name) => !SUITES.some((suite) => suite.name === name)
	);
	if (unknown.length > 0) {
		throw new Error(
			`unknown suite ${unknown.join(', ')}; --list names them`
		);
	}
	const selected =
		args.length > 0
			? SUITES.filter((suite) => args.includes(suite.name))
			: SUITES;

	const bins = resolveBinaries();
	log(`sd-daemon: ${bins.daemon}`);
	log(`sd-cli: ${bins.cli}`);

	const results: {name: string; passed: boolean; seconds: number}[] = [];
	const started = performance.now();
	for (const suite of selected) {
		const suiteStarted = performance.now();
		const passed = await runSuite(suite, bins);
		results.push({
			name: suite.name,
			passed,
			seconds: (performance.now() - suiteStarted) / 1000
		});
	}

	console.log('');
	for (const result of results) {
		log(
			`${result.passed ? 'pass' : 'FAIL'}  ${result.name.padEnd(18)} ${result.seconds.toFixed(1)}s`
		);
	}
	const failed = results.filter((result) => !result.passed).length;
	log(
		`${results.length - failed} passed, ${failed} failed in ${((performance.now() - started) / 1000).toFixed(1)}s`
	);
	if (failed > 0) process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, async () => {
		await current?.stop();
		process.exit(130);
	});
}

await main();
