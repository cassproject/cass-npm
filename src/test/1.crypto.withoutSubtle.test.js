let chai = require("chai");
let realCrypto = require("crypto");
require("../../index.js");
let EcAes = require("../com/eduworks/ec/crypto/EcAes.js");
let EcAesCtrAsync = require("../com/eduworks/ec/crypto/EcAesCtrAsync.js");
let EcCrypto = require("../com/eduworks/ec/crypto/EcCrypto.js");
let EcPpk = require("../com/eduworks/ec/crypto/EcPpk.js");
let EcRsaOaepAsync = require("../com/eduworks/ec/crypto/EcRsaOaepAsync.js");
let EcRsaOaepAsyncWorker = require("../com/eduworks/ec/crypto/EcRsaOaepAsyncWorker.js");

let assert = chai.assert;

// Browsers provide crypto.subtle only on HTTPS and localhost. On a page served over plain HTTP from anywhere
// else, these methods fall back to forge, and must behave as they do with crypto.subtle.
describe("Cryptography without crypto.subtle", function () {
    this.timeout(30000);

    // With FIPS mode forced on, Node's crypto.subtle refuses to sign with SHA-1, so there is nothing to compare with.
    const sha1Refused = realCrypto.getFips?.() == 1 && !process.env.FIPS;
    const realSubtle = globalThis.crypto?.subtle;
    const realWorkers = EcRsaOaepAsyncWorker.w;
    const realCaching = EcCrypto.caching;
    const realTestMode = EcCrypto.testMode;
    let ppk = null;
    let pk = null;
    const secret = EcAes.newIv(32);
    const iv = EcAes.newIv(16);

    const hideSubtle = () => Object.defineProperty(globalThis.crypto, "subtle", { value: undefined, configurable: true });
    const restoreSubtle = () => { delete globalThis.crypto.subtle; };
    const withSubtle = async (fn) => {
        restoreSubtle();
        try {
            return await fn();
        } finally {
            hideSubtle();
        }
    };

    before(async function () {
        if (realSubtle == null) this.skip();
        ppk = await EcPpk.generateKeyAsync();
        pk = ppk.toPk();
        EcCrypto.caching = false;
        EcCrypto.testMode = false;
        hideSubtle();
        assert.isUndefined(globalThis.crypto.subtle);
    });

    after(() => {
        if (realSubtle == null) return;
        restoreSubtle();
        EcRsaOaepAsyncWorker.w = realWorkers;
        EcCrypto.caching = realCaching;
        EcCrypto.testMode = realTestMode;
        assert.strictEqual(globalThis.crypto.subtle, realSubtle);
    });

    for (const text of ["plain text", "é ü 漢字 😀"]) {
        for (const [sign, verify] of [["sign", "verify"], ["signSha256", "verifySha256"]]) {
            (sign === "sign" && sha1Refused ? it.skip : it)(`${sign} and ${verify} agree with crypto.subtle: ${text}`, async () => {
                const promise = EcRsaOaepAsync[sign](ppk, text);
                assert.instanceOf(promise, Promise);
                const signature = await promise;
                assert.isTrue(await withSubtle(() => EcRsaOaepAsync[verify](pk, text, signature)));

                const native = await withSubtle(() => EcRsaOaepAsync[sign](ppk, text));
                const verified = EcRsaOaepAsync[verify](pk, text, native);
                assert.instanceOf(verified, Promise);
                assert.isTrue(await verified);
                assert.isFalse(await EcRsaOaepAsync[verify](pk, text + "!", native));
            });
        }

        it(`encrypt and decrypt (RSA) agree with crypto.subtle: ${text}`, async () => {
            const encrypted = EcRsaOaepAsync.encrypt(pk, text);
            assert.instanceOf(encrypted, Promise);
            const ciphertext = await encrypted;
            assert.equal(await withSubtle(() => EcRsaOaepAsync.decrypt(ppk, ciphertext)), text);
            const decrypted = EcRsaOaepAsync.decrypt(ppk, ciphertext);
            assert.instanceOf(decrypted, Promise);
            assert.equal(await decrypted, text);
        });

        it(`encrypt and decrypt (AES) agree with crypto.subtle: ${text}`, async () => {
            const encrypted = EcAesCtrAsync.encrypt(text, secret, iv);
            assert.instanceOf(encrypted, Promise);
            const ciphertext = await encrypted;
            assert.equal(ciphertext, await withSubtle(() => EcAesCtrAsync.encrypt(text, secret, iv)));
            const decrypted = EcAesCtrAsync.decrypt(ciphertext, secret, iv);
            assert.instanceOf(decrypted, Promise);
            assert.equal(await decrypted, text);
        });
    }

    it("calls the success callback", async () => {
        let passed = null;
        await EcRsaOaepAsync.sign(ppk, "text", (signature) => { passed = signature; });
        assert.isString(passed);
    });

    it("rejects, or calls the failure callback, when signing fails", async () => {
        let thrown = null;
        await EcRsaOaepAsync.signSha256(null, "text").catch((error) => { thrown = error; });
        assert.instanceOf(thrown, Error);
        let passed = null;
        await EcRsaOaepAsync.signSha256(null, "text", null, (error) => { passed = error; });
        assert.instanceOf(passed, Error);
    });

    it("gives null for text that cannot be decrypted", async () => {
        assert.isNull(await EcRsaOaepAsync.decrypt(ppk, "AAAA"));
    });

    it("EcRsaOaepAsyncWorker signs when no worker could be started", async () => {
        EcRsaOaepAsyncWorker.w = [];
        const signature = await EcRsaOaepAsyncWorker.sign(ppk, "text").then((s) => s);
        assert.isTrue(await EcRsaOaepAsyncWorker.verify(pk, "text", signature));
        const signatureSha256 = await EcRsaOaepAsyncWorker.signSha256(ppk, "text", (s) => s);
        assert.isTrue(await EcRsaOaepAsyncWorker.verifySha256(pk, "text", signatureSha256));
    });
});
