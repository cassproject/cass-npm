let forge = require("node-forge");
let EcPpk = require("../com/eduworks/ec/crypto/EcPpk.js");
let chai = require("chai");

let assert = chai.assert;

describe("EcPpk.generateKeyAsync", function () {
    this.timeout(30000);
    const realGenerateKeyPair = forge.pki.rsa.generateKeyPair;

    afterEach(() => {
        forge.pki.rsa.generateKeyPair = realGenerateKeyPair;
    });

    const failWith = (err) => {
        forge.pki.rsa.generateKeyPair = (options, callback) => { setTimeout(() => callback(err), 0); };
    };
    const outcome = (promise) => promise.then((value) => ({ value }), (error) => ({ error }));

    it("resolves to the key it passes to the callback", async () => {
        let passed = null;
        const ppk = await EcPpk.generateKeyAsync((p) => { passed = p; });
        assert.instanceOf(ppk, EcPpk);
        assert.strictEqual(passed, ppk);
        assert.include(ppk.toPem(), "PRIVATE KEY");
    });

    it("rejects with the error when the key cannot be generated, without calling the callback", async () => {
        const failure = new Error("no key");
        failWith(failure);
        let called = false;
        const { error } = await outcome(EcPpk.generateKeyAsync(() => { called = true; }));
        assert.strictEqual(error, failure);
        assert.isFalse(called);
    });

    it("rejects when neither a key nor an error arrives", async () => {
        failWith(null);
        const { error } = await outcome(EcPpk.generateKeyAsync());
        assert.instanceOf(error, Error);
    });
});
