pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/bitify.circom";

template BlindPolicy(DEPTH) {
    // Public inputs (exact order required by BellVault verifier & SDK):
    // [policyRoot, recipientField, tokenField, amount, payloadField]
    signal input policyRoot;
    signal input recipientField;
    signal input tokenField;
    signal input amount;
    signal input payloadField;

    // Private witness inputs
    signal input secretPerTxCap;
    signal input secretSalt;
    signal input pathElements[DEPTH];
    signal input pathIndices[DEPTH];

    // 1. Leaf commitment: Poseidon(4)([recipientField, tokenField, secretPerTxCap, secretSalt])
    component leafHasher = Poseidon(4);
    leafHasher.inputs[0] <== recipientField;
    leafHasher.inputs[1] <== tokenField;
    leafHasher.inputs[2] <== secretPerTxCap;
    leafHasher.inputs[3] <== secretSalt;

    // 2. Depth-DEPTH Poseidon Merkle inclusion proof
    signal hash[DEPTH + 1];
    hash[0] <== leafHasher.out;

    component levelHashers[DEPTH];
    signal left[DEPTH];
    signal right[DEPTH];

    for (var i = 0; i < DEPTH; i++) {
        // Boolean constraint on Merkle path index
        pathIndices[i] * (1 - pathIndices[i]) === 0;

        // Mux current hash and sibling element based on pathIndices[i]
        left[i] <== hash[i] + pathIndices[i] * (pathElements[i] - hash[i]);
        right[i] <== pathElements[i] + pathIndices[i] * (hash[i] - pathElements[i]);

        levelHashers[i] = Poseidon(2);
        levelHashers[i].inputs[0] <== left[i];
        levelHashers[i].inputs[1] <== right[i];

        hash[i + 1] <== levelHashers[i].out;
    }

    hash[DEPTH] === policyRoot;

    // 3. Range-check amount and secretPerTxCap to 64 bits to prevent field wrap-around
    component amountBits = Num2Bits(64);
    amountBits.in <== amount;

    component capBits = Num2Bits(64);
    capBits.in <== secretPerTxCap;

    // Positive & bounded amount: 0 < amount <= secretPerTxCap
    component gt0 = GreaterThan(64);
    gt0.in[0] <== amount;
    gt0.in[1] <== 0;
    gt0.out === 1;

    component leCap = LessEqThan(64);
    leCap.in[0] <== amount;
    leCap.in[1] <== secretPerTxCap;
    leCap.out === 1;

    // 4. Non-trivial payloadField binding so payloadField cannot be swapped without re-proving
    signal payloadSq <== payloadField * payloadField;
}

component main {public [policyRoot, recipientField, tokenField, amount, payloadField]} = BlindPolicy(4);
