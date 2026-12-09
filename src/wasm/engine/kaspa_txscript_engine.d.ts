/* tslint:disable */
/* eslint-disable */
/**
 * Human-readable opcodes of a hex-encoded script (`script_to_str` in Rust). Throws on malformed input.
 */
export function disassembleScript(scriptHex: string): string;
/**
 * Version of the embedded `kaspa-txscript` crate.
 */
export function engineVersion(): string;
/**
 * Version of this package.
 */
export function bindingVersion(): string;
/**
 * r" Deferred promise - an object that has `resolve()` and `reject()`
 * r" functions that can be called outside of the promise body.
 * r" WARNING: This function uses `eval` and can not be used in environments
 * r" where dynamically-created code can not be executed such as web browser
 * r" extensions.
 * r" @category General
 */
export function defer(): Promise<any>;
/**
 * Initialize Rust panic handler in console mode.
 *
 * This will output additional debug information during a panic to the console.
 * This function should be called right after loading WASM libraries.
 * @category General
 */
export function initConsolePanicHook(): void;
/**
 * Initialize Rust panic handler in browser mode.
 *
 * This will output additional debug information during a panic in the browser
 * by creating a full-screen `DIV`. This is useful on mobile devices or where
 * the user otherwise has no access to console/developer tools. Use
 * {@link presentPanicHookLogs} to activate the panic logs in the
 * browser environment.
 * @see {@link presentPanicHookLogs}
 * @category General
 */
export function initBrowserPanicHook(): void;
/**
 * Present panic logs to the user in the browser.
 *
 * This function should be called after a panic has occurred and the
 * browser-based panic hook has been activated. It will present the
 * collected panic logs in a full-screen `DIV` in the browser.
 * @see {@link initBrowserPanicHook}
 * @category General
 */
export function presentPanicHookLogs(): void;
/**
 * Configuration for the WASM32 bindings runtime interface.
 * @see {@link IWASM32BindingsConfig}
 * @category General
 */
export function initWASM32Bindings(config: IWASM32BindingsConfig): void;
/**
 * Set the logger log level using a string representation.
 * Available variants are: 'off', 'error', 'warn', 'info', 'debug', 'trace'
 * @category General
 */
export function setLogLevel(level: "off" | "error" | "warn" | "info" | "debug" | "trace"): void;
/**
 *
 *  Kaspa `Address` version (`PubKey`, `PubKey ECDSA`, `ScriptHash`)
 *
 * @category Address
 */
export enum AddressVersion {
  /**
   * PubKey addresses always have the version byte set to 0
   */
  PubKey = 0,
  /**
   * PubKey ECDSA addresses always have the version byte set to 1
   */
  PubKeyECDSA = 1,
  /**
   * ScriptHash addresses always have the version byte set to 8
   */
  ScriptHash = 8,
}
/**
 * @category Consensus
 */
export enum NetworkType {
  Mainnet = 0,
  Testnet = 1,
  Devnet = 2,
  Simnet = 3,
}

/** Mirrors the Rust `EngineFlags`. */
export interface EngineFlags {
  /** Script units charged for each signature operation. Defaults to the native engine default. */
  sigopScriptUnits?: bigint | number;
}
/** Stack entries as hex, bottom first. */
export interface ExecutionStacks {
  dstack: string[];
  astack: string[];
}
/** What the methods of `TxScriptEngine` throw. */
export interface TxScriptEngineError extends Error {
  /** Variant name of the Rust `TxScriptError`, such as "EvalFalse", or "InvalidArgument" or "EngineConsumed". */
  code: string;
}



/**
 * Interface defines the structure of a Script Public Key.
 * 
 * @category Consensus
 */
export interface IScriptPublicKey {
    version : number;
    script: HexString;
}



/**
 * Interface for configuring workflow-rs WASM32 bindings.
 * 
 * @category General
 */
export interface IWASM32BindingsConfig {
    /**
     * This option can be used to disable the validation of class names
     * for instances of classes exported by Rust WASM32 when passing
     * these classes to WASM32 functions.
     * 
     * This can be useful to programmatically disable checks when using
     * a bundler that mangles class symbol names.
     */
    validateClassNames : boolean;
}



    /**
     * Generic network address representation.
     * 
     * @category General
     */
    export interface INetworkAddress {
        /**
         * IPv4 or IPv6 address.
         */
        ip: string;
        /**
         * Optional port number.
         */
        port?: number;
    }


/**
 *
 * Abortable trigger wraps an `Arc<AtomicBool>`, which can be cloned
 * to signal task terminating using an atomic bool.
 *
 * ```text
 * let abortable = Abortable::default();
 * let result = my_task(abortable).await?;
 * // ... elsewhere
 * abortable.abort();
 * ```
 *
 * @category General
 */
export class Abortable {
  free(): void;
  isAborted(): boolean;
  constructor();
  abort(): void;
  check(): void;
  reset(): void;
}
/**
 * Error emitted by [`Abortable`].
 * @category General
 */
export class Aborted {
  private constructor();
  free(): void;
}
/**
 * Kaspa [`Address`] struct that serializes to and from an address format string: `kaspa:qz0s...t8cv`.
 *
 * @category Address
 */
export class Address {
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  constructor(address: string);
  /**
   * Convert an address to a string.
   */
  toString(): string;
  static validate(address: string): boolean;
  readonly prefix: string;
  readonly payload: string;
  readonly version: string;
  set setPrefix(value: string);
}
/**
 * @category General
 */
export class Hash {
  free(): void;
  constructor(hex_str: string);
  toString(): string;
}
/**
 *
 * NetworkId is a unique identifier for a kaspa network instance.
 * It is composed of a network type and an optional suffix.
 *
 * @category Consensus
 */
export class NetworkId {
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  toString(): string;
  addressPrefix(): string;
  constructor(value: any);
  type: NetworkType;
  get suffix(): number | undefined;
  set suffix(value: number | null | undefined);
  readonly id: string;
}
/**
 * Represents a Kaspad ScriptPublicKey
 * @category Consensus
 */
export class ScriptPublicKey {
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  constructor(version: number, script: any);
  version: number;
  readonly script: string;
}
export class SigHashType {
  private constructor();
  free(): void;
}
/**
 * Holds details about an individual transaction output in a utxo
 * set such as whether or not it was contained in a coinbase tx, the daa
 * score of the block that accepts the tx, its public key script, and how
 * much it pays.
 * @category Consensus
 */
export class TransactionUtxoEntry {
  private constructor();
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  amount: bigint;
  scriptPublicKey: ScriptPublicKey;
  blockDaaScore: bigint;
  isCoinbase: boolean;
  get covenantId(): Hash | undefined;
  set covenantId(value: Hash | null | undefined);
}
/**
 * The Kaspa script engine. Each method calls the Rust method of the same name.
 * Failures are thrown as a `TxScriptEngineError`.
 */
export class TxScriptEngine {
  free(): void;
  /**
   * Runs a script without a transaction and without a script units limit. Opcodes that need a transaction fail.
   */
  static fromScript(script: string | Uint8Array, flags?: EngineFlags | null): TxScriptEngine;
  /**
   * False inside a branch that does not run.
   */
  isExecuting(): boolean;
  /**
   * Number of signature operations so far.
   */
  usedSigOps(): number;
  /**
   * Executes one opcode, together with the data it pushes: "51", or "02abcd".
   */
  executeOpcode(opcode: string | Uint8Array): void;
  /**
   * Script units used so far.
   */
  usedScriptUnits(): bigint;
  /**
   * Contents of the log buffer: one line per opcode, with both stacks as they were before it.
   * Includes opcodes in branches that do not run.
   */
  opcodeExecutionLog(): string;
  /**
   * Runs one input of a transaction, given as the output of `serializeToSafeJSON()`, with no script units limit.
   * The network does apply a limit, so success here does not mean that the network accepts the input.
   */
  static fromTransactionInput(safeJson: string, inputIndex: number, flags?: EngineFlags | null): TxScriptEngine;
  /**
   * Runs the whole script and returns the final stacks. Does not check that the result is true, so returning
   * normally does not mean that the script succeeded. Afterwards only `opcodeExecutionLog()` still works.
   */
  executeAndReturnStacks(): ExecutionStacks;
  /**
   * Starts logging. Call it before executing, then read `opcodeExecutionLog()`.
   */
  withOpcodeExecutionLogBuffer(): void;
  /**
   * Like `fromScript`, with a script units limit.
   */
  static fromScriptWithScriptUnitsLimit(script: string | Uint8Array, scriptUnitsLimit: bigint | number, flags?: EngineFlags | null): TxScriptEngine;
  /**
   * An engine without a script or transaction, for use with `executeOpcode`.
   */
  constructor(flags?: EngineFlags | null);
  /**
   * Like `fromTransactionInput`, with a script units limit.
   */
  static fromTransactionInputWithScriptUnitsLimit(safeJson: string, inputIndex: number, scriptUnitsLimit: bigint | number, flags?: EngineFlags | null): TxScriptEngine;
  /**
   * The current stacks. A successful `execute()` removes the final result, so the data stack is then empty.
   */
  stacks(): ExecutionStacks;
  /**
   * Runs the whole script. Throws if it fails.
   */
  execute(): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_txscriptengine_free: (a: number, b: number) => void;
  readonly bindingVersion: (a: number) => void;
  readonly disassembleScript: (a: number, b: number, c: number) => void;
  readonly engineVersion: (a: number) => void;
  readonly txscriptengine_execute: (a: number, b: number) => void;
  readonly txscriptengine_executeAndReturnStacks: (a: number, b: number) => void;
  readonly txscriptengine_executeOpcode: (a: number, b: number, c: number) => void;
  readonly txscriptengine_fromScript: (a: number, b: number, c: number) => void;
  readonly txscriptengine_fromScriptWithScriptUnitsLimit: (a: number, b: number, c: number, d: number) => void;
  readonly txscriptengine_fromTransactionInput: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly txscriptengine_fromTransactionInputWithScriptUnitsLimit: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly txscriptengine_isExecuting: (a: number, b: number) => void;
  readonly txscriptengine_new: (a: number, b: number) => void;
  readonly txscriptengine_opcodeExecutionLog: (a: number, b: number) => void;
  readonly txscriptengine_stacks: (a: number, b: number) => void;
  readonly txscriptengine_usedScriptUnits: (a: number, b: number) => void;
  readonly txscriptengine_usedSigOps: (a: number, b: number) => void;
  readonly txscriptengine_withOpcodeExecutionLogBuffer: (a: number, b: number) => void;
  readonly __wbg_get_networkid_suffix: (a: number) => number;
  readonly __wbg_get_networkid_type: (a: number) => number;
  readonly __wbg_get_scriptpublickey_version: (a: number) => number;
  readonly __wbg_get_transactionutxoentry_amount: (a: number) => bigint;
  readonly __wbg_get_transactionutxoentry_blockDaaScore: (a: number) => bigint;
  readonly __wbg_get_transactionutxoentry_covenantId: (a: number) => number;
  readonly __wbg_get_transactionutxoentry_isCoinbase: (a: number) => number;
  readonly __wbg_get_transactionutxoentry_scriptPublicKey: (a: number) => number;
  readonly __wbg_networkid_free: (a: number, b: number) => void;
  readonly __wbg_scriptpublickey_free: (a: number, b: number) => void;
  readonly __wbg_set_networkid_suffix: (a: number, b: number) => void;
  readonly __wbg_set_networkid_type: (a: number, b: number) => void;
  readonly __wbg_set_scriptpublickey_version: (a: number, b: number) => void;
  readonly __wbg_set_transactionutxoentry_amount: (a: number, b: bigint) => void;
  readonly __wbg_set_transactionutxoentry_blockDaaScore: (a: number, b: bigint) => void;
  readonly __wbg_set_transactionutxoentry_covenantId: (a: number, b: number) => void;
  readonly __wbg_set_transactionutxoentry_isCoinbase: (a: number, b: number) => void;
  readonly __wbg_set_transactionutxoentry_scriptPublicKey: (a: number, b: number) => void;
  readonly __wbg_sighashtype_free: (a: number, b: number) => void;
  readonly __wbg_transactionutxoentry_free: (a: number, b: number) => void;
  readonly networkid_addressPrefix: (a: number, b: number) => void;
  readonly networkid_ctor: (a: number, b: number) => void;
  readonly networkid_id: (a: number, b: number) => void;
  readonly scriptpublickey_constructor: (a: number, b: number, c: number) => void;
  readonly scriptpublickey_script_as_hex: (a: number, b: number) => void;
  readonly networkid_toString: (a: number, b: number) => void;
  readonly rustsecp256k1_v0_10_0_context_create: (a: number) => number;
  readonly rustsecp256k1_v0_10_0_context_destroy: (a: number) => void;
  readonly rustsecp256k1_v0_10_0_default_error_callback_fn: (a: number, b: number) => void;
  readonly rustsecp256k1_v0_10_0_default_illegal_callback_fn: (a: number, b: number) => void;
  readonly __wbg_address_free: (a: number, b: number) => void;
  readonly address_constructor: (a: number, b: number) => number;
  readonly address_payload: (a: number, b: number) => void;
  readonly address_prefix: (a: number, b: number) => void;
  readonly address_set_setPrefix: (a: number, b: number, c: number) => void;
  readonly address_toString: (a: number, b: number) => void;
  readonly address_validate: (a: number, b: number) => number;
  readonly address_version: (a: number, b: number) => void;
  readonly __wbg_hash_free: (a: number, b: number) => void;
  readonly hash_constructor: (a: number, b: number) => number;
  readonly hash_toString: (a: number, b: number) => void;
  readonly defer: () => number;
  readonly initBrowserPanicHook: () => void;
  readonly initConsolePanicHook: () => void;
  readonly initWASM32Bindings: (a: number, b: number) => void;
  readonly presentPanicHookLogs: () => void;
  readonly __wbg_abortable_free: (a: number, b: number) => void;
  readonly __wbg_aborted_free: (a: number, b: number) => void;
  readonly abortable_abort: (a: number) => void;
  readonly abortable_check: (a: number, b: number) => void;
  readonly abortable_isAborted: (a: number) => number;
  readonly abortable_new: () => number;
  readonly abortable_reset: (a: number) => void;
  readonly setLogLevel: (a: number) => void;
  readonly __wbindgen_export_0: (a: number) => void;
  readonly __wbindgen_export_1: (a: number, b: number, c: number) => void;
  readonly __wbindgen_export_2: (a: number, b: number) => number;
  readonly __wbindgen_export_3: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
