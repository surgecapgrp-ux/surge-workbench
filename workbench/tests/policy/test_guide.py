"""Run the same Python modules that exparsed loads into Pyodide."""
import calendar
import importlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from decimal import Decimal

ROOT = Path(__file__).resolve().parents[2]


def setUpModule():
    global runtime, adapter, engine
    runtime = tempfile.TemporaryDirectory()
    for name, code in json.loads((ROOT/'exparsed/underwriting-sources.json').read_text()).items():
        target = Path(runtime.name, name)
        target.parent.mkdir(exist_ok=True)
        target.write_text(code)
    sys.path.insert(0, str(Path(runtime.name, 'adapter')))
    adapter = importlib.import_module('exparsed_adapter')
    engine = importlib.import_module('uw')


def tearDownModule():
    runtime.cleanup()


def statement(month, opening, credits, payments=(), first=1):
    last = calendar.monthrange(2026, month)[1]
    prefix = f'2026-{month:02d}-'
    rows = [(first, credits, 'Stripe payout')] if credits else []
    rows += [(day, -amount, 'Capital Funding ACH remittance') for day, amount in payments]
    return dict(name=f'month-{month}.pdf', accountKey='1111', accountLast4='1111', status='verified',
                period=dict(start=prefix+f'{first:02d}', end=prefix+str(last)), **{'class':'statement'},
                summary=dict(beginning=opening, ending=opening+sum(amt for _,amt,_ in rows)),
                columns='date|section|amount|balance|page|description',
                rows=[f'{prefix}{d:02d}|{"dep" if amt>0 else "elec"}|{amt:.2f}||1|{desc}' for d,amt,desc in rows])


def run(files):
    result = json.loads(adapter.page_run(json.dumps(dict(format='ledger-v1', files=files))))
    assert result['ok'], result.get('error')
    return result


def balanced(month, opening, rows):
    """A statement whose rows print running balances, so a debit can take the account below zero."""
    s, bal, out = statement(month, opening, 0), opening, []
    for day, amt, desc in rows:
        bal += amt
        out.append(f'2026-{month:02d}-{day:02d}|{"dep" if amt>0 else "elec"}|{amt:.2f}|{bal:.2f}|1|{desc}')
    s.update(rows=out, summary=dict(beginning=opening, ending=bal))
    return s, bal


# PR #26 (Slice 2): the bundled engine prints the guide's gap labels in capitals (docs/underwriting-guide.md).
LOWER_GAP = re.compile(r'\bn/a\b|none observed')


def od_run():
    jan, bal = balanced(1, 1000, [(2, 5000, 'Stripe payout'), (10, -6500, 'Equipment purchase'), (15, 2000, 'Stripe payout')])
    feb, _ = balanced(2, bal, [(2, 5000, 'Stripe payout')])
    return run([jan, feb])


class GuideTest(unittest.TestCase):
    def test_calendar_and_cent_precision(self):
        result = run([statement(1, 0, 12001), statement(2, 12001, 0), statement(3, 12001, 9000, first=3)])
        audit = result['audit']
        self.assertEqual([m['counted'] for m in audit['months']], [True, True, False])
        self.assertEqual(Decimal(audit['capacity']['basis']), Decimal('6000.50'))
        self.assertEqual(sum(Decimal(s['total']) for s in audit['streams']), 12001)
        ceiling = result['tables'][6]['rows'][4]
        self.assertEqual(ceiling[1:4], ['$3,600.30', '$830.84', '$166.14'])
        self.assertEqual(audit['peak_month'], None)
        self.assertEqual(result['tables'][4]['rows'][0][1], 'UNAVAILABLE')

    def test_unreconciled_full_period(self):
        bad = statement(1, 0, 10000)
        bad['summary']['ending'] += 0.06
        r = run([bad])
        self.assertFalse(r['audit']['months'][0]['counted'])
        self.assertIsNone(r['audit']['capacity']['headline'])
        self.assertEqual(r['audit']['liquidity']['eod_dates'], 0)

    def test_peak_counts_only_qualifying_cleared_payments(self):
        jan = statement(1, 1000, 20000, [(5,100),(12,100),(19,100),(26,100)])
        feb = statement(2, 20600, 20000, [(2,200),(9,200),(16,200),(23,200)])
        r = run([jan,feb])
        self.assertEqual(Decimal(r['audit']['peak_month']['amount']),800)
        self.assertEqual(r['audit']['peak_month']['month'],'2026-02')
        self.assertEqual(len(r['audit']['peak_month']['txn_ids']),4)
        self.assertLess(Decimal(r['tables'][4]['rows'][2][1].replace('$','')),0)

    def test_primary_servicing_account_does_not_borrow_other_revenue(self):
        jan = statement(1, 1000, 20000, [(5,100),(12,100),(19,100),(26,100)])
        other = statement(1, 0, 80000)
        other.update(name='other.pdf', accountKey='2222', accountLast4='2222')
        a = run([jan,other])['audit']
        self.assertEqual(a['primary_account'], '1111')
        self.assertEqual(Decimal(a['capacity']['basis']), 20000)
        self.assertEqual(Decimal(a['months'][0]['gross']), 20000)

    def test_unrelated_funding_document_cannot_prove_credit_amount(self):
        f = statement(1, 0, 2500)
        f['rows'][0] = f['rows'][0].replace('Stripe payout','Wire received')
        doc = dict(name='agreement', docKind='funding contract', status='not-statement',markdown='Loan proceeds $12,500.00 from Acme.')
        text = json.dumps(dict(format='ledger-v1', files=[f,doc]))
        result = json.loads(adapter.page_run(text))
        q = next(q for q in result['questions']['questions'] if q['type']=='credit')
        j = dict(ledger_sha256=result['audit']['ledger_sha256'], answers=[dict(
            question_id=q['question_id'], tag='STRIP_FUNDING',
            evidence=dict(kind='document', doc_id='agreement', quote=doc['markdown']))])
        rejected = json.loads(adapter.page_run(text,json.dumps(j)))
        self.assertFalse(rejected['ok'])
        self.assertIn('amount',rejected['error'])

    def test_t1_remains_t1_after_proven_timely_retry(self):
        f = statement(1,1000,5000)
        f['rows'] += [
            '2026-01-05|elec|-100.00||1|ORIG CO NAME:ACME FUNDING ORIG ID:998877 MCA REMITTANCE TRACE# 123456',
            '2026-01-06|dep|100.00||1|ACH RETURN R08 ACME FUNDING ORIG ID:998877',
            '2026-01-07|elec|-100.00||1|ORIG CO NAME:ACME FUNDING ORIG ID:998877 RETRY']
        f['summary']['ending'] -= 100
        a=run([f])['audit']
        self.assertEqual(len(a['returns']),1)
        chain=a['returns'][0]
        self.assertEqual((chain['tier'],chain['date']),('T1','2026-01-06'))
        self.assertTrue(chain['cured'].startswith('Y'))
        self.assertTrue(chain['retry_id'])

    def test_gap_labels_use_the_guide_vocabulary(self):
        r = od_run()
        t5 = next(t for t in r['tables'] if t['title'].startswith('Table 5'))
        self.assertEqual({row[2] for row in t5['rows'][:-1]}, {'NONE OBSERVED', 'NONE OBSERVED; excluded from total'})
        t7 = next(t for t in r['tables'] if t['title'].startswith('Table 7'))
        self.assertEqual(t7['rows'][0][3:5] + t7['rows'][0][6:], ['N/A (OD-only)', 'N/A', 'N/A (paid by OD)'])
        n = r['audit']['narrative']
        self.assertTrue(n['commingling'].startswith('Commingling Status: NONE OBSERVED;'), n['commingling'])
        self.assertIn('0 Class A return chain(s) (T1 0, T2 0), 0 uncured', n['will'])
        self.assertNotRegex(n['will'], r'T3|n/a')
        self.assertIn('- **Commingling:** Commingling Status: NONE OBSERVED;', r['report'])
        # r['ok'] means checker/validate_report.py passed; no lowercase gap label anywhere in the report or its tables.
        self.assertTrue(r['ok'])
        self.assertIsNone(LOWER_GAP.search(r['report']))
        self.assertIsNone(LOWER_GAP.search(json.dumps(r['tables'])))
        # With no counted month the obligation basis is absent evidence, not a search that found nothing.
        bad = statement(1, 0, 10000)
        bad['summary']['ending'] += 0.06
        u = run([bad])
        t5 = next(t for t in u['tables'] if t['title'].startswith('Table 5'))
        self.assertEqual({row[2] for row in t5['rows'][:-1]}, {'UNAVAILABLE', 'UNAVAILABLE; excluded from total'})
        self.assertTrue(u['audit']['narrative']['commingling'].startswith('Commingling Status: INDETERMINATE'))
        self.assertIsNone(LOWER_GAP.search(u['report']))

    def test_withheld_computed_month_runs(self):
        # Slice 5c-A (D3): a month a non-verified file covers comes with its figures withheld as null.
        withheld = dict(month='2026-02', verified=False, adb=None, grossInflows=None, depositCount=None,
                        grossOutflows=None, withheldBecause=['month-2.pdf'])
        text = json.dumps(dict(format='ledger-v1', files=[statement(1, 1000, 5000)],
                               computed=[dict(account='1111', notes=[], months=[withheld])]))
        result = json.loads(adapter.page_run(text))
        self.assertTrue(result['ok'], result.get('error'))

    def test_paid_by_od_event_is_never_an_uncured_return(self):
        # D8: "N/A (paid by OD)" starts with N, so a startswith("N") count would take it for an uncured "N" chain.
        r = od_run()
        event = r['audit']['returns'][0]
        self.assertEqual(event['cured'], 'N/A (paid by OD)')
        self.assertTrue(event['cured'].startswith('N'))
        self.assertNotEqual(event['cured'].split(' ')[0], 'N')
        self.assertIn('0 uncured', r['audit']['narrative']['will'])
        t9 = next(t for t in r['tables'] if t['title'].startswith('Table 9'))
        self.assertIn('uncured 0', next(row for row in t9['rows'] if row[0] == 'Returned/NSF debit events')[2])
        # Every uncured count in the engine reads the first word of the cure, as Table 7's summary does.
        src = json.loads((ROOT/'exparsed/underwriting-sources.json').read_text())['engine/uw.py']
        self.assertNotRegex(src, r"""\[["']cured["']\]\.startswith\(["']N["']\)""")
        self.assertEqual(len(re.findall(r"""\[["']cured["']\]\.split\(["'] ["']\)\[0\] == ["']N["']""", src)), 3)



# PR #28: the bundle is built from exparsed/underwriting/, and the headless CLI answers exactly as the page does.
UW = ROOT/'underwriting'
SRC = ROOT.parent/'exparsed/underwriting'
OLD_HOLIDAYS = ('2025-01-01 2025-01-20 2025-02-17 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-10-13 2025-11-11 2025-11-27 '
                '2025-12-25 2026-01-01 2026-01-19 2026-02-16 2026-05-25 2026-06-19 2026-09-07 2026-10-12 2026-11-11 2026-11-26 '
                '2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-05-31 2027-07-05 2027-09-06 2027-10-11 2027-11-11 2027-11-25').split()


def load_file(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def cli(*args):
    return subprocess.run([sys.executable, str(SRC/'cli.py'), *map(str, args)], capture_output=True, text=True, encoding='utf-8')


class BundleTest(unittest.TestCase):
    def test_bundle_matches_the_unpacked_files(self):
        bundle = load_file('bundle', UW/'bundle.py')
        self.assertIsNone(bundle.check())
        self.assertEqual(subprocess.run([sys.executable, str(UW/'bundle.py'), '--check'], capture_output=True).returncode, 0)
        data = bundle.build()
        self.assertEqual(data, bundle.build())
        self.assertEqual(data, (ROOT/'exparsed/underwriting-sources.json').read_bytes())
        self.assertFalse(data.endswith(b'\n'))
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp)
            for k in bundle.KEYS:
                (copy/k).parent.mkdir(parents=True, exist_ok=True)
                (copy/k).write_bytes((SRC/k).read_bytes())
            uw = copy/'adapter/exparsed_adapter.py'
            uw.write_bytes(uw.read_bytes().replace(b'Saturday', b'saturday', 1))
            self.assertEqual(bundle.check(copy), 'adapter/exparsed_adapter.py differs')
            uw.write_bytes(b'x = 1\r\n')
            self.assertRaisesRegex(ValueError, 'carriage return', bundle.build, copy)
            uw.write_bytes(b'x = "\xed\xa0\x80"\n')  # a UTF-8-encoded lone surrogate
            self.assertRaises(UnicodeDecodeError, bundle.build, copy)

    def test_checker_policy_numbers_match_the_engine(self):
        checker = load_file('validate_report_bundled', Path(runtime.name, 'checker/validate_report.py'))
        for name in ('HOLDBACK_SHARE', 'BUSINESS_DAYS_PER_MONTH', 'WEEKS_PER_MONTH'):
            self.assertEqual(getattr(checker, name), getattr(engine, name), name)

    def test_docstring_states_the_live_conversions(self):
        self.assertNotIn('4 and 2', engine.__doc__)
        self.assertNotIn('V3.3', engine.__doc__)


class CliParityTest(unittest.TestCase):
    def test_cli_prints_what_the_page_gets(self):
        f = statement(1, 1000, 5000, [(5, 100), (12, 100)])
        f['rows'][0] = f['rows'][0].replace('Stripe payout', 'Café Stripe payout')
        text = json.dumps(dict(format='ledger-v1', files=[f]), ensure_ascii=False)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, 'ledger.json')
            path.write_text(text, encoding='utf-8')
            r = cli(path, '--owner', 'Jane Doe')
            self.assertEqual(r.returncode, 0, r.stdout[-500:])
            self.assertEqual(json.loads(r.stdout), json.loads(adapter.page_run(text, None, ('Jane Doe',))))
            bad = Path(tmp, '1999.json')
            bad.write_text(text.replace('2026-', '1999-'), encoding='utf-8')
            r = cli(bad)
            self.assertEqual(r.returncode, 1)
            self.assertIn('outside 2000-2100', json.loads(r.stdout)['error'])
            r = cli(Path(tmp, 'missing.json'))
            self.assertEqual((r.returncode, json.loads(r.stdout)['ok']), (1, False))
        self.assertEqual(cli().returncode, 2)

    def test_ledger_sha256_ignores_formatting(self):
        text = json.dumps(dict(format='ledger-v1', files=[statement(1, 1000, 5000)]))
        led = json.loads(adapter.normalized(text))
        forms = [json.dumps(led).encode(), json.dumps(led, indent=1).encode(),
                 json.dumps(dict(reversed(list(led.items()))), indent=1, ensure_ascii=False).encode()]
        shas = {engine.underwrite(raw).audit['ledger_sha256'] for raw in forms}
        self.assertEqual(shas, {json.loads(adapter.page_run(text))['audit']['ledger_sha256']})
        self.assertRaisesRegex(engine.UWError, 'invalid JSON', engine.underwrite, b'{')
        self.assertRaisesRegex(engine.UWError, 'not canonical', engine.underwrite, b'{"x": NaN}')


class HolidayTest(unittest.TestCase):
    def test_rule_reproduces_the_old_table_and_later_years(self):
        self.assertEqual([h for y in (2025, 2026, 2027) for h in adapter.fed_holidays(y)], OLD_HOLIDAYS)
        self.assertEqual(adapter.fed_holidays(2024), ['2024-01-01', '2024-01-15', '2024-02-19', '2024-05-27', '2024-06-19',
                                                      '2024-07-04', '2024-09-02', '2024-10-14', '2024-11-11', '2024-11-28', '2024-12-25'])
        every = {h for y in range(2024, 2036) for h in adapter.fed_holidays(y)}
        for saturday in ('2026-07-04', '2028-01-01', '2028-11-11', '2032-06-19', '2032-12-25', '2033-01-01', '2034-11-11'):
            self.assertNotIn(saturday, every)
        self.assertNotIn('2026-07-03', every)
        self.assertIn('2027-07-05', every)  # Sunday the 4th
        self.assertNotIn('2027-12-31', every)

    def test_holidays_cover_a_year_either_side(self):
        led = json.loads(adapter.normalized(json.dumps(dict(format='ledger-v1', files=[statement(1, 0, 5000)]))))
        self.assertEqual(led['holidays'], [h for y in (2025, 2026, 2027) for h in adapter.fed_holidays(y)])
        self.assertIn('2025-12-25', led['holidays'])
        self.assertEqual(led['holiday_rule'], 'fed-v1 (Sun->Mon, Sat not observed)')
        for year in ('1999-', '0001-'):
            text = json.dumps(dict(format='ledger-v1', files=[statement(1, 0, 5000)])).replace('2026-', year)
            r = json.loads(adapter.page_run(text))
            self.assertFalse(r['ok'])
            self.assertIn('outside 2000-2100', r['error'])


class PolicyManifestTest(unittest.TestCase):
    def test_audit_policy(self):
        text = json.dumps(dict(format='ledger-v1', files=[statement(1, 0, 5000)]))
        a = run(json.loads(text)['files'])['audit']
        p = a['policy']
        self.assertEqual(set(p), {'engine_version', 'policy_version', 'policy_hash', 'holiday_rule', 'parameters'})
        self.assertEqual((p['engine_version'], p['policy_version']), (a['engine_version'], a['policy_version']))
        self.assertEqual(p['policy_hash'], engine.POLICY_HASH)
        self.assertEqual({s['policy_hash'] for s in a['stages']}, {engine.POLICY_HASH})
        self.assertEqual(p['holiday_rule'], 'fed-v1 (Sun->Mon, Sat not observed)')
        self.assertEqual(p['parameters'], json.loads(json.dumps(engine.policy_parameters())))
        self.assertEqual(p['parameters']['BUSINESS_DAYS_PER_MONTH'], '21.67')
        self.assertEqual(p['parameters']['GAP_MONTHLY_BD'], [18, 25])
        self.assertEqual(Decimal(p['parameters']['WEEKS_PER_MONTH']), engine.WEEKS_PER_MONTH)
        self.assertNotIn('CHARACTER_LABELS', p['parameters'])
        led = json.loads(adapter.normalized(text))
        del led['holiday_rule']
        self.assertIsNone(engine.underwrite(json.dumps(led).encode()).audit['policy']['holiday_rule'])


class AdditiveFieldsTest(unittest.TestCase):
    def test_pr29_file_fields_do_not_change_the_normalized_ledger(self):
        files = [statement(1, 1000, 5000), statement(2, 6000, 4000)]
        rich = [dict(f, reading='text layer', ocrPagesUsed=[2], accountLink=dict(statement='s.pdf', opening=1500, firstDate='2026-01-05'),
                     opticalRepairs=[dict(field='p1 r2 amount', page=1, read='206.00', taken='200.00', source='vision')],
                     omittedRows=[dict(ownedBy='s.pdf', rows=['2026-01-05|dep|100.00||1|Deposit'])]) for f in files]
        self.assertEqual(adapter.normalized(json.dumps(dict(format='ledger-v1', files=rich))),
                         adapter.normalized(json.dumps(dict(format='ledger-v1', files=files))))


class HeadlessParseTest(unittest.TestCase):
    def test_pr30_parsed_csv_runs_through_the_engine_cli(self):
        repo = ROOT.parent
        parsed = subprocess.run(['node', str(repo/'exparsed/cli/parse-ledger.mjs'), str(repo/'exparsed/tests/samples/chase-export.csv')],
                                capture_output=True, text=True, encoding='utf-8')
        self.assertEqual(parsed.returncode, 0, parsed.stderr)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, 'ledger.json')
            path.write_text(parsed.stdout, encoding='utf-8')
            r = cli(path)
        self.assertEqual(r.returncode, 0, r.stdout[-500:])
        out = json.loads(r.stdout)
        self.assertTrue(out['ok'])
        self.assertTrue(out['tables'] and out['audit'] and out['report'])


class Pr27Test(unittest.TestCase):
    def test_duplicate_statement_is_not_counted_twice(self):
        s = statement(3, 1000, 5000)
        # What the page exports for the same statement loaded twice (lgOwnRows): the copy keeps no rows.
        dup = dict(s, name='month-3 (1).pdf', rows=[], rowsOmitted='1 rows on dates covered by month-3.pdf (same transactions; omitted)')
        one, two = (run(files)['audit']['months'] for files in ([s], [s, dup]))
        self.assertEqual(two, one)
        self.assertEqual((two[0]['gross'], two[0]['counted']), ('5000.00', True))

    def test_unnumbered_file_meets_its_computed_figures(self):
        s = dict(statement(3, 1000, 5000), name='foo.pdf', accountKey=None, accountLast4=None)
        def src(gross):
            return dict(format='ledger-v1', files=[s], computed=[dict(account='unknown:foo.pdf', notes=['no account number found in this file'],
                                                                     months=[dict(month='2026-03', grossInflows=gross)])])
        led = json.loads(adapter.normalized(json.dumps(src(5000.00))))
        self.assertIn('no account number found in this file', led['accounts'][0]['integrity_note'])
        self.assertEqual(json.loads(adapter.page_run(json.dumps(src(5000.00))))['audit']['exparsed_crosscheck'],
                         dict(months_compared=1, mismatches=[]))
        bad = json.loads(adapter.page_run(json.dumps(src(4900.00))))
        self.assertEqual(len(bad['audit']['exparsed_crosscheck']['mismatches']), 1)
        self.assertIn('Gross credits Mar-26: engine $5,000.00, Exparsed computed $4,900.00', bad['report'])


if __name__ == '__main__':
    unittest.main()
