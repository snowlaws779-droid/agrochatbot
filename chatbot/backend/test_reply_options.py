import unittest
from unittest.mock import patch

import httpx
from reply_options import with_options


class ReplyOptionsTests(unittest.TestCase):
    @patch("reply_options.httpx.post")
    def test_buttons_and_fallback(self, post):
        answer = "What are you shipping?"
        for data, expected in [
            ('["Fruit","Vegetables","Grain"]', answer + '\n\n<Options items="Fruit, Vegetables, Grain" />'),
            ('["<Card />","Fruit"]', answer),
            ('["Fruit","fruit"]', answer),
            ('["Compare wind speed","Delhi"]', answer),
            ("bad json", answer),
        ]:
            post.return_value = httpx.Response(
                200,
                request=httpx.Request("POST", "https://example.org"),
                json={"content": [{"type": "text", "text": data}]},
            )
            self.assertEqual(with_options("mock", "Export", answer), expected)
            self.assertEqual(post.call_args.kwargs["json"]["model"], "claude-haiku-5-5")
        post.side_effect = httpx.ReadTimeout("slow")
        self.assertEqual(with_options("mock", "Export", answer), answer)

    @patch("billing.settle")
    @patch("billing.storage.reserve", return_value="reservation")
    @patch("billing.httpx.post")
    def test_haiku_budget(self, post, reserve, settle):
        from fastapi import HTTPException

        post.return_value = httpx.Response(
            200,
            request=httpx.Request("POST", "https://example.org"),
            json={
                "usage": {"input_tokens": 500, "output_tokens": 30},
                "content": [{"type": "text", "text": '["Fruit","Grain"]'}],
            },
        )
        self.assertIn("<Options", with_options("mock", "Export", "What cargo?", "user"))
        settle.assert_called_once_with("reservation", reserve.call_args.args[1], 650)
        reserve.side_effect = HTTPException(429)
        self.assertEqual(with_options("mock", "Export", "What cargo?", "user"), "What cargo?")
        post.assert_called_once()
