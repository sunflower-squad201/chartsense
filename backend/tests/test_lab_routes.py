import json
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import app
from backend.lab_routes import demo_pair


class TestSyntheticLab(TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_guest_initial_view_has_no_future_or_answer_metadata(self):
        response = self.client.get('/api/lab/twins')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        body = response.json()
        self.assertEqual(body['data_kind'], 'synthetic')
        dataset, drafts = demo_pair()
        self.assertEqual(len(body['scenarios']), 2)
        allowed = {'scenario_id', 'data_kind', 'instrument', 'timeframe', 'source', 'objective', 'difficulty', 'tasks', 'hints', 'candles', 'hidden_count', 'review_status', 'generation_mode'}
        for view, draft in zip(body['scenarios'], drafts):
            self.assertEqual(set(view), allowed)
            self.assertEqual(view['review_status'], 'synthetic_demo_review_pending')
            self.assertEqual(view['generation_mode'], 'deterministic_template')
            self.assertEqual(view['candles'][-1]['timestamp'], dataset.series.candles[draft.candidate.observation_end].timestamp)
            self.assertGreater(view['hidden_count'], 0)

    def test_reveal_one_and_end_and_reject_invalid_cursor(self):
        initial = self.client.get('/api/lab/twins').json()['scenarios']
        advanced = self.client.get('/api/lab/twins?reveal=1').json()['scenarios']
        for before, after in zip(initial, advanced):
            self.assertEqual(after['candles'][:-1], before['candles'])
            self.assertEqual(after['hidden_count'], before['hidden_count'] - 1)
        limit = initial[0]['hidden_count']
        done = self.client.get(f'/api/lab/twins?reveal={limit}').json()['scenarios']
        self.assertTrue(all(view['hidden_count'] == 0 for view in done))
        self.assertEqual(self.client.get(f'/api/lab/twins?reveal={limit+1}').status_code, 422)
        self.assertEqual(self.client.get('/api/lab/twins?reveal=-1').status_code, 422)

    def test_ask_reconstructs_only_visible_data(self):
        with patch('backend.lab_routes.generate_reply', return_value='Look at the earlier highs.') as model:
            response = self.client.post('/api/lab/twins/ask', json={'chart': 0, 'reveal': 0, 'message': 'What should I observe?'})
        self.assertEqual(response.status_code, 200)
        context = json.loads(model.call_args.kwargs['context'].split('Chart context: ', 1)[1])
        initial = self.client.get('/api/lab/twins').json()['scenarios'][0]
        self.assertEqual(len(context['visible_candles']), len(initial['candles']))
        self.assertNotIn('timestamp', context['visible_candles'][0])
        self.assertNotIn('outcome', context)
        invalid = self.client.post('/api/lab/twins/ask', json={'chart': 0, 'reveal': 0, 'message': 'What?', 'visible_candles': []})
        self.assertEqual(invalid.status_code, 422)
