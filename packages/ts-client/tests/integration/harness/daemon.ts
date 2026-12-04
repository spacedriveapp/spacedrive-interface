/**
 * Starts a real sd-daemon for one bridge suite and drives it through sd-cli.
 *
 * The daemon runs as a named instance on its own data directory, so its port
 * and data never collide with a desktop daemon on 6969 or with another suite.
 * Setup goes through the CLI so the suites exercise the same binaries a user
 * installs, with no Rust test code in between.
 */

import {existsSync} from 'fs';
import {readFile} from 'fs/promises';
import {createServer} from 'net';
import {join} from 'path';
import type {Subprocess} from 'bun';

const EXE = process.platform === 'win32' ? '.exe' : '';

/** The platform suffix release assets carry, such as linux-x86_64. */
function assetPlatform(): string {
	const os =
		process.platform === 'darwin'
			? 'macos'
			: process.platform === 'win32'
				? 'windows'
				: process.platform;
	const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
	return `${os}-${arch}`;
}

export interface Binaries {
	daemon: string;
	cli: string;
}

/**
 * Finds sd-daemon and sd-cli from SD_DAEMON_BIN and SD_CLI_BIN, or inside
 * SD_BIN_DIR under either their cargo names or their release asset names.
 */
export function resolveBinaries(): Binaries {
	const platform = assetPlatform();
	const dir = process.env.SD_BIN_DIR;
	const find = (envVar: string, names: string[]): string => {
		const explicit = process.env[envVar];
		if (explicit) {
			if (!existsSync(explicit)) {
				throw new Error(
					`${envVar} points at ${explicit}, which does not exist`
				);
			}
			return explicit;
		}
		if (dir) {
			for (const name of names) {
				const candidate = join(dir, name + EXE);
				if (existsSync(candidate)) return candidate;
			}
			throw new Error(
				`none of ${names.join(', ')} found in SD_BIN_DIR=${dir}`
			);
		}
		throw new Error(`set ${envVar} or SD_BIN_DIR`);
	};
	return {
		daemon: find('SD_DAEMON_BIN', ['sd-daemon', `sd-daemon-${platform}`]),
		cli: find('SD_CLI_BIN', ['sd-cli', 'sd', `sd-${platform}`])
	};
}

/** The port sd-daemon derives from an instance name (sd-core-types addr.rs). */
export function instancePort(name: string): number {
	let sum = 0;
	for (const byte of new TextEncoder().encode(name)) sum += byte;
	return 6970 + (sum % 1000);
}

function portIsFree(port: number): Promise<boolean> {
	return new Promise((resolve) => {
		const server = createServer();
		server.once('error', () => resolve(false));
		server.listen(port, '127.0.0.1', () =>
			server.close(() => resolve(true))
		);
	});
}

/** Picks an instance name whose derived port nothing is listening on. */
async function freeInstance(prefix: string): Promise<string> {
	for (let attempt = 0; attempt < 50; attempt++) {
		const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
		const name = `${prefix}-${suffix}`;
		if (await portIsFree(instancePort(name))) return name;
	}
	throw new Error('no free daemon port found after 50 instance names');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

interface JobInfo {
	id: string;
	name: string;
	status: string;
	error_message?: string | null;
}

export class TestDaemon {
	readonly instance: string;
	readonly socketAddr: string;
	readonly instanceDir: string;
	private proc: Subprocess | null = null;

	private constructor(
		readonly bins: Binaries,
		readonly dataDir: string,
		instance: string
	) {
		this.instance = instance;
		this.socketAddr = `127.0.0.1:${instancePort(instance)}`;
		this.instanceDir = join(dataDir, 'instances', instance);
	}

	/**
	 * Starts a daemon on dataDir and waits until it answers. Default sources
	 * stay off so the library holds only what the suite tracks.
	 */
	static async start(
		bins: Binaries,
		dataDir: string,
		prefix: string
	): Promise<TestDaemon> {
		const daemon = new TestDaemon(
			bins,
			dataDir,
			await freeInstance(prefix)
		);
		const log = Bun.file(join(dataDir, 'daemon.out.log'));
		daemon.proc = Bun.spawn(
			[
				bins.daemon,
				'--data-dir',
				dataDir,
				'--instance',
				daemon.instance,
				'--no-default-sources'
			],
			{stdout: log, stderr: log, stdin: 'ignore'}
		);
		const deadline = Date.now() + 60_000;
		while (Date.now() < deadline) {
			if (daemon.proc.exitCode !== null) {
				throw new Error(
					`sd-daemon exited with code ${daemon.proc.exitCode} during startup`
				);
			}
			const status = await daemon.tryCli(['status']);
			if (status.ok && existsSync(join(daemon.instanceDir, 'rpc.secret')))
				return daemon;
			await sleep(250);
		}
		await daemon.stop();
		throw new Error('sd-daemon did not answer within 60s');
	}

	private async tryCli(
		args: string[]
	): Promise<{ok: boolean; stdout: string; stderr: string}> {
		const proc = Bun.spawn(
			[
				this.bins.cli,
				'--data-dir',
				this.dataDir,
				'--instance',
				this.instance,
				'--format',
				'json',
				...args
			],
			{stdout: 'pipe', stderr: 'pipe', stdin: 'ignore'}
		);
		const [stdout, stderr, code] = await Promise.all([
			new Response(proc.stdout).text(),
			new Response(proc.stderr).text(),
			proc.exited
		]);
		return {ok: code === 0, stdout, stderr};
	}

	/** Runs an sd-cli command against this daemon and parses its JSON output. */
	async cli<T = any>(...args: string[]): Promise<T> {
		const result = await this.tryCli(args);
		if (!result.ok) {
			throw new Error(
				`sd-cli ${args.join(' ')} failed: ${result.stderr.trim() || result.stdout.trim()}`
			);
		}
		return JSON.parse(result.stdout) as T;
	}

	/** The secret the daemon wrote for RPC clients, exactly as written. */
	rpcSecret(): Promise<string> {
		return readFile(join(this.instanceDir, 'rpc.secret'), 'utf-8');
	}

	async deviceSlug(): Promise<string> {
		const status = await this.cli<{device_info: {slug: string}}>('status');
		return status.device_info.slug;
	}

	/** Creates a library; the CLI selects it for the commands that follow. */
	async createLibrary(name: string): Promise<string> {
		const out = await this.cli<{library_id: string}>(
			'library',
			'create',
			name
		);
		return out.library_id;
	}

	/** Tracks a directory as a source in the selected library and waits for its walk. */
	async track(path: string): Promise<void> {
		const out = await this.cli<{job_id: string | null}>(
			'sources',
			'track',
			path
		);
		if (!out.job_id) throw new Error(`tracking ${path} dispatched no walk`);
		await this.waitForJob(out.job_id);
	}

	async waitForJob(id: string, timeoutMs = 120_000): Promise<void> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			const job = await this.cli<JobInfo>('job', 'info', id);
			if (job.status === 'completed') return;
			if (TERMINAL.has(job.status)) {
				throw new Error(
					`job ${job.name} ${id} ended ${job.status}: ${job.error_message ?? ''}`
				);
			}
			await sleep(200);
		}
		throw new Error(`job ${id} did not finish within ${timeoutMs / 1000}s`);
	}

	/**
	 * Waits until a job named jobName has run and every job in the library has
	 * reached a terminal state.
	 */
	async waitForJobsSettled(
		libraryId: string,
		jobName: string,
		timeoutMs = 120_000
	): Promise<void> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			// `job list` prints one document per library, so ask for this library's alone.
			const {jobs} = await this.cli<{jobs: JobInfo[]}>(
				'op',
				'jobs.list',
				'--library',
				libraryId,
				'--json',
				'{"status":null}'
			);
			const seen = jobs.some((job) => job.name === jobName);
			if (seen && jobs.every((job) => TERMINAL.has(job.status))) return;
			await sleep(250);
		}
		throw new Error(`jobs did not settle within ${timeoutMs / 1000}s`);
	}

	/**
	 * Walks a directory no source tracks into the volume index, the way the
	 * explorer does when it opens one: the first listing dispatches the walk,
	 * and the listing answers from the index once the walk is done.
	 */
	async browse(
		libraryId: string,
		deviceSlug: string,
		path: string,
		expected: number
	): Promise<void> {
		const input = JSON.stringify({
			path: {Physical: {device_slug: deviceSlug, path}},
			sort_by: 'name',
			limit: null,
			include_hidden: false,
			folders_first: true
		});
		const deadline = Date.now() + 60_000;
		let seen = 0;
		while (Date.now() < deadline) {
			const listing = await this.cli<{files: unknown[]}>(
				'op',
				'files.directory_listing',
				'--library',
				libraryId,
				'--json',
				input
			);
			seen = listing.files.length;
			if (seen >= expected) return;
			await sleep(250);
		}
		throw new Error(
			`browsing ${path} listed ${seen} of ${expected} entries after 60s`
		);
	}

	/** Stops the daemon with SIGTERM, which it handles as a clean shutdown. */
	async stop(): Promise<void> {
		const proc = this.proc;
		if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
		proc.kill('SIGTERM');
		let timer: ReturnType<typeof setTimeout> | undefined;
		const exited = await Promise.race([
			proc.exited.then(() => true),
			new Promise<false>((resolve) => {
				timer = setTimeout(() => resolve(false), 15_000);
			})
		]);
		clearTimeout(timer);
		if (!exited) {
			proc.kill('SIGKILL');
			await proc.exited;
		}
	}
}
