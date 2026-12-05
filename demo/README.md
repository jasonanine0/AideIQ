# Browser demo

The real staff and supervisor app, running from one page with made up data kept in the browser. `demo-api.js` stands in for the API and follows the same rules (required questions, the 2 hour guardian check, approval needing a DDD code and the guardian call). Voice is off in the demo.

```bash
cd ../mobile
EXPO_PUBLIC_API_URL=https://demo.aideiq.invalid npx expo export --platform web --output-dir /tmp/demo-dist
python3 ../demo/build.py /tmp/demo-dist aideiq-demo.html
```

It is for showing the app. The real system is `api/` plus `mobile/`.
