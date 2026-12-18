# Validation

The repository contains 25,167 hierarchy records, including 23,050 standards, substandards, indicators, and state extensions, plus 23 explicit not-applicable ELA records. Browsing these files or importing the catalog requires no validation tools or Python packages.

Run the standard-library checks with:

```sh
python tools/validate.py
```

Checks cover unique IDs and paths, parent-child nesting, cycles, catalog consistency, statement and publication checksums, path lengths, relative links, subject and grade-band counts, and CTE source-cell relationships. Social studies additionally checks all 17 code scopes, all 609 standards, all 3,365 relevant source lines, and statement wording against the source layout. Grade-6 math and ELA and middle-school science have explicit reference-set checks.

For a deeper source check, `audit_sources.py` independently extracts science, arts, PE, computer science, world languages, WIDA, and health references, plus all 22,139 normative statement cells in the 52 CTE workbooks.

Only this optional audit requires the dependency in [tools/requirements-audit.txt](../tools/requirements-audit.txt):

```sh
python -m pip install -r tools/requirements-audit.txt
python tools/audit_sources.py
```

Both commands print a JSON report and exit with a nonzero status if checks fail. They do not modify repository files. Generated reports are not committed: rerun the checks for the current state, or read the [GitHub Actions results](https://github.com/inquiryforge/Standards/actions/workflows/validate.yml), which run integrity checks on pushes and pull requests. If you want to save a local report, create a `reports/` directory and redirect command output there; that directory is ignored by Git.

The two helper modules support these commands: `common.py` reads the record format for validation and supplies shared constants; `cte_workbook.py` reads the source XLSX cells for the optional audit. Original PDFs, workbooks, coverage maps, and source-code notes remain in `sources/` because records cite them and checks depend on them.

The retained [social studies source audit](social-studies-source-audit.json) is the original independent PDF-extraction comparison of all 609 codes. It is historical evidence, not a report of the latest run. Current integrity checks verify those codes, source lines, and wording against the retained source layout on every run.

Code-set and checksum checks establish coverage and consistency; they are not publisher certification of every character in every subject.

## Advanced Placement

The Advanced Placement records (1,055 records, 856 learning objectives and key concepts) come from the College Board's AP World History: Modern and AP U.S. History Course and Exam Descriptions (effective Fall 2026). They are national frameworks, so their records use the jurisdiction `US` and are not Michigan standards. The PDFs are not stored in this repository: `sources/manifest.json` lists each one by its College Board address and the SHA-256 of the retrieved file.

`tools/ap_extract.py` reads a PDF into `sources/ap/<course>.json` and `tools/ap_records.py` turns those files into records, the catalog entries, the source entries and the expected counts. `tools/ap_audit.py <pdf> <json>` compares the extraction with the PDF independently: every topic heading, every printed KC code and every learning objective on the required-content pages must be present. Both tools need PyMuPDF; `validate.py` does not.

The audit reports three AP U.S. History KC codes (KC-6.1.I.i, KC-7.3.III.C.i and KC-8.2.1.C) that appear only on the optional source pages, not in the required course content, so the records leave them out.
