import json
import sqlite3
import unittest
from datetime import datetime, timedelta, timezone
from report import setup, record, render


class Analytics(unittest.TestCase):
    def test_requests(self):
        db = sqlite3.connect(':memory:')
        setup(db)
        now = datetime(2026, 12, 12, tzinfo=timezone.utc)
        geo = {'192.0.2.1': {'country': {'iso_code': 'FR'}}}

        def visit(path, ua='Chrome Mobile', status='200', when=now):
            data = ['192.0.2.1', 'GET', status, path, 'https://example.org/private?q=secret', ua]
            record(db, b'playstats: '+json.dumps(data).encode(), when, b'key', geo)

        visit('/')
        visit('/astra/index.html')
        visit('/legoplane/', 'Googlebot')
        visit('/ws')
        visit('/zepplins/', status='404')
        visit('/', when=now-timedelta(days=1))
        html = render(db, now)
        for value in ['FR', 'example.org', 'Astra', '1 / 2', '1 / 1']:
            self.assertIn(value, html)
        for value in ['192.0.2.1', 'secret', 'Chrome Mobile', 'Googlebot']:
            self.assertNotIn(value, str(list(db.iterdump())))
        render(db, now+timedelta(days=30))
        for table in ['counts', 'visitors']:
            self.assertFalse(db.execute('SELECT * FROM '+table).fetchall())
