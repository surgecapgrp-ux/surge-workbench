"""Run the same Python modules that exparsed loads into Pyodide."""
import calendar
import importlib
import json
from pathlib import Path
import re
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


if __name__ == '__main__':
    unittest.main()
