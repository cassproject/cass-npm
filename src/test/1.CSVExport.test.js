require('../../index.js');
const chai = require('chai');
const sinon = require('sinon');

const assert = chai.assert;

const CTX = "https://schema.cassproject.org/0.4";

describe('CSVExport.CSVExportProcess', () => {
    const competency = (props) => Object.assign({ "@context": CTX, "@type": "Competency" }, props);

    it('skips falsy entries when building the export', () => {
        const p = new CSVExport.CSVExportProcess();
        p.buildExport([null, competency({ "@id": "http://x/1", name: "One" }), undefined, 0, "", false, competency({ "@id": "http://x/2", name: "Two" })], false);
        assert.lengthOf(p.csvOutput, 2);
        assert.equal(p.csvOutput[0].name, "One");
        assert.equal(p.csvOutput[1].name, "Two");
    });

    it('flattens nested objects with dotted names when not piped', () => {
        const p = new CSVExport.CSVExportProcess();
        p.buildExport([competency({ "@id": "http://x/1", name: { "@language": "en", "@value": "One" } })], false);
        assert.equal(p.csvOutput[0]["name.@language"], "en");
        assert.equal(p.csvOutput[0]["name.@value"], "One");
    });

    it('joins piped arrays and objects with |', () => {
        const p = new CSVExport.CSVExportProcess();
        p.buildExport([competency({
            "@id": "http://x/1",
            "ceasn:keyword": ["a", "b"],
            "ceasn:nested": { first: "x", second: ["y", "z"] }
        })], true);
        assert.equal(p.csvOutput[0]["ceasn:keyword"], "a|b");
        assert.equal(p.csvOutput[0]["ceasn:nested"], "x|y|z");
    });

    it('formats piped ceterms:versionIdentifier entries as code~type~uri', () => {
        const p = new CSVExport.CSVExportProcess();
        p.buildExport([competency({
            "@id": "http://x/1",
            "ceterms:versionIdentifier": [
                { "ceterms:identifierValueCode": "1.0", "ceterms:identifierTypeName": { "en-us": "Version" }, "ceterms:identifierType": "http://t/1" },
                { "ceterms:identifierValueCode": "2.0" },
                { "ceterms:identifierTypeName": { "en-us": "Only" } }
            ]
        })], true);
        // Entries without an identifierType get no "|" separator; the final character is always dropped.
        assert.equal(p.csvOutput[0]["ceterms:versionIdentifier"], "1.0~Version~http://t/1|2.0~Only");
    });

    it('fills missing columns with empty strings on earlier rows', () => {
        const p = new CSVExport.CSVExportProcess();
        p.buildExport([competency({ "@id": "http://x/1", name: "One" }), competency({ "@id": "http://x/2", name: "Two", description: "D" })], false);
        assert.strictEqual(p.csvOutput[0].description, "");
        assert.equal(p.csvOutput[1].description, "D");
    });
});

describe('CSVExport.exportFramework', () => {
    const hadWindow = typeof window !== 'undefined';
    let files, framework, records, success, failure;

    beforeEach(() => {
        files = {};
        framework = Object.assign(new EcFramework(), {name: "Solo"});
        records = {"http://x/fw": framework};
        sinon.stub(EcRepository, 'get').callsFake((id, onSuccess, onFailure) =>
            cassPromisify(Promise.resolve(records[id]), onSuccess, onFailure));
        success = sinon.spy(() => Object.keys(files));
        failure = sinon.spy();

        // Capture the actual CSV downloads without opening a browser window.
        if (!hadWindow) global.window = {document: {createElement() {}}};
        sinon.stub(window.document, 'createElement').callThrough().withArgs('a').callsFake(() => ({
            setAttribute(key, value) { this[key] = value; },
            click() { files[this.download] = decodeURIComponent(this.href.split(',')[1]); },
            dispatchEvent() { this.click(); }
        }));
    });

    afterEach(() => {
        sinon.restore();
        if (!hadWindow) delete global.window;
    });

    async function runExport() {
        await CSVExport.exportFramework("http://x/fw", success, failure);
        sinon.assert.notCalled(failure);
        sinon.assert.calledOnce(success);
        assert.sameMembers(success.firstCall.returnValue, ["Solo - Competencies.csv", "Solo - Relations.csv"]);
    }

    it('writes the competencies and a header-only file when relations are missing', async () => {
        framework.competency = ["http://x/1"];
        records["http://x/1"] = Object.assign(new EcCompetency(), {name: "One", code: "C1"});
        await runExport();
        const rows = Papa.parse(files["Solo - Competencies.csv"], {header: true}).data;
        assert.deepEqual(rows.map(row => row.name), ["One"]);
        assert.equal(rows[0].code, "C1");
        assert.deepEqual(Papa.parse(files["Solo - Relations.csv"]).data,
            [["@context", "@id", "@type", "relationType", "source", "target"]]);
    });

    it('exports both headers for missing competencies and an empty relation list', async () => {
        framework.relation = [];
        await runExport();
        assert.deepEqual(Papa.parse(files["Solo - Competencies.csv"]).data,
            [["@context", "@id", "@type", "description", "name"]]);
        assert.lengthOf(Papa.parse(files["Solo - Relations.csv"]).data, 1);
    });

    it('waits for slower competencies before reporting both downloads', async () => {
        framework.competency = ["http://x/1"];
        framework.relation = ["http://x/r"];
        records["http://x/1"] = new Promise(resolve => setTimeout(() => resolve(new EcCompetency()), 0));
        records["http://x/r"] = Object.assign(new EcAlignment(), {source: "http://x/1", target: "http://x/2", relationType: "narrows"});
        await runExport();
        const rows = Papa.parse(files["Solo - Relations.csv"], {header: true}).data;
        assert.equal(rows[0].relationType, "narrows");
    });
});
