declare module "circomlibjs" {
  export interface PoseidonField {
    toObject(value: unknown): bigint;
  }

  export interface Poseidon {
    (inputs: Array<bigint | number | string>): unknown;
    F: PoseidonField;
  }

  export function buildPoseidon(curve?: string): Promise<Poseidon>;
}

declare module "snarkjs" {
  export interface Groth16FullProveResult {
    proof: {
      pi_a: string[];
      pi_b: string[][];
      pi_c: string[];
      protocol?: string;
      curve?: string;
    };
    publicSignals: string[];
  }

  export const groth16: {
    fullProve(
      input: Record<string, string | number | Array<string | number>>,
      wasmFile: string | Uint8Array,
      zkeyFile: string | Uint8Array,
    ): Promise<Groth16FullProveResult>;
    verify(
      vKey: Record<string, unknown>,
      publicSignals: string[],
      proof: Record<string, unknown>,
    ): Promise<boolean>;
  };
}
