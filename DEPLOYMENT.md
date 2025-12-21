# Deployment Guide

Complete guide for deploying the CF AI Collaborative Debugger to Cloudflare Workers.

## Pre-Deployment Checklist

### ✅ Requirements
- [ ] Cloudflare account created
- [ ] Workers Paid plan enabled ($5/month - required for Durable Objects)
- [ ] Node.js 18+ installed
- [ ] Wrangler CLI installed (`npm install -g wrangler`)
- [ ] Account authenticated (`wrangler login`)

### ✅ Configuration
- [ ] `account_id` set in `wrangler.toml`
- [ ] All dependencies installed (`npm install`)
- [ ] TypeScript compiles without errors (`npm run typecheck`)
- [ ] Build succeeds (`npm run build`)

### ✅ Testing
- [ ] Local development server runs (`npm run dev`)
- [ ] Can create sessions via API
- [ ] WebSocket connections work
- [ ] AI analysis returns results
- [ ] Messages are persisted in SQLite

## Deployment Steps

### Step 1: Verify Configuration

Check [wrangler.toml](wrangler.toml):

```toml
name = "cf-ai-collaborative-debugger"
main = "src/index.ts"
compatibility_date = "2025-01-15"

account_id = "your-account-id-here"  # ← MUST BE SET

[[durable_objects.bindings]]
name = "DEBUGGING_SESSION"
class_name = "DebuggingSession"
script_name = "cf-ai-collaborative-debugger"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["DebuggingSession"]

[ai]
binding = "AI"
```

### Step 2: Authenticate

```bash
# Login to Cloudflare
wrangler login

# Verify authentication
wrangler whoami
```

Expected output:
```
You are logged in with an OAuth Token, associated with the email <your-email>!
Account ID: <your-account-id>
```

### Step 3: Test Build

```bash
# Run TypeScript type checking
npm run typecheck

# Build the project
npm run build

# Check for errors
echo $?  # Should output: 0
```

### Step 4: Deploy to Development

```bash
# Deploy to development (workers.dev subdomain)
npm run deploy
```

Expected output:
```
✨ Successfully published your script to
 https://cf-ai-collaborative-debugger.<your-subdomain>.workers.dev
```

### Step 5: Verify Deployment

```bash
# Test health endpoint
curl https://cf-ai-collaborative-debugger.<your-subdomain>.workers.dev/health

# Expected response:
# {"status":"healthy","service":"cf-ai-collaborative-debugger","timestamp":1705334400000}

# Create a session
curl -X POST https://cf-ai-collaborative-debugger.<your-subdomain>.workers.dev/api/session/create

# Expected response:
# {"sessionId":"...","websocketUrl":"/api/session/.../ws"}
```

### Step 6: Monitor Logs

```bash
# Watch live logs
wrangler tail

# Test WebSocket and see logs in real-time
```

### Step 7: Production Deployment (Optional)

Configure production environment in [wrangler.toml](wrangler.toml):

```toml
[env.production]
name = "cf-ai-collaborative-debugger-prod"
vars = { ENVIRONMENT = "production" }
```

Deploy to production:

```bash
npm run deploy:prod
```

## Post-Deployment Verification

### 1. Health Check
```bash
curl https://your-worker-url.workers.dev/health
```

### 2. Session Creation
```bash
curl -X POST https://your-worker-url.workers.dev/api/session/create
```

### 3. WebSocket Connection

Use the [test-client.html](test-client.html) file:
1. Open `test-client.html` in browser
2. Change server URL to your deployed URL
3. Click "Create New Session"
4. Click "Connect"
5. Send code for analysis

### 4. AI Analysis

Send a code snippet and verify AI responds:
- Should receive `code` event
- Should receive `analysis` event with classification
- Should receive `chat` event with AI explanation

## Custom Domain (Optional)

### Add Custom Domain

```bash
# Add a route to your zone
wrangler routes add "debugger.yourdomain.com/*" \
  --zone-id <your-zone-id> \
  --script cf-ai-collaborative-debugger
```

Or via Cloudflare Dashboard:
1. Go to Workers & Pages
2. Select your worker
3. Click "Triggers" tab
4. Click "Add Custom Domain"
5. Enter your domain: `debugger.yourdomain.com`

### Update CORS (if needed)

Edit [src/index.ts](src/index.ts):

```typescript
const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://yourdomain.com',
  // ... other headers
};
```

## Monitoring & Observability

### View Analytics

```bash
# Open dashboard
wrangler dashboard
```

Then navigate to: Workers & Pages → Your Worker → Analytics

### Live Logs

```bash
# Stream logs
wrangler tail

# Filter by status
wrangler tail --status error

# Search for specific text
wrangler tail --search "AI analysis"
```

### Error Tracking

Add error tracking to [src/index.ts](src/index.ts):

```typescript
// In catch blocks
console.error('Error:', error);

// Use Sentry, LogFlare, or similar (optional)
```

## Scaling Considerations

### Durable Objects Limits
- **Storage per object**: 128MB
- **CPU time per request**: 50 seconds (configured in wrangler.toml)
- **WebSocket connections**: 10,000 per Durable Object

### Workers AI Limits
- **Free tier**: 10,000 neurons per day
- **Paid tier**: Based on usage
- **Rate limits**: ~50 requests/minute

### Session Management
- **Max session duration**: 1 hour (configurable)
- **Max clients per session**: 10 (configurable)
- **Cleanup**: Implement session expiration logic

## Cost Estimation

### Workers Paid Plan
- **Base**: $5/month
- **Requests**: $0.50/million requests (first 10M included)
- **Duration**: $12.50/million GB-seconds (first 400,000 GB-s included)

### Workers AI
- **Llama 3.3 70B**: ~$0.015 per 1,000 tokens
- **Estimated**: ~$0.001 per code analysis

### Durable Objects
- **Requests**: $0.15 per million (after first 1M free)
- **Duration**: $12.50 per million GB-seconds (after first 400,000 GB-s)
- **Storage**: No additional cost for SQLite

### Example Monthly Cost
- 10,000 sessions/month
- 50,000 code analyses/month
- 100,000 chat messages/month

**Estimated**: $5 (base) + $1 (AI) + $0.50 (DO) = **~$6.50/month**

## Security Best Practices

### Before Production

1. **Add Authentication**
   - Implement API keys or OAuth
   - Validate session access

2. **Rate Limiting**
   - Limit API requests per IP
   - Limit AI analyses per session

3. **Input Validation**
   - Sanitize all WebSocket messages
   - Validate code snippet sizes

4. **CORS Configuration**
   - Restrict allowed origins in production
   - Use specific domains instead of `*`

5. **Secrets Management**
   - Use environment variables for sensitive data
   - Never commit secrets to git

## Rollback Procedure

If deployment fails or has issues:

```bash
# List deployments
wrangler deployments list

# Rollback to previous version
wrangler rollback <deployment-id>
```

Or manually:

```bash
# Deploy previous working commit
git checkout <previous-commit-hash>
npm run deploy
git checkout main
```

## CI/CD Integration

### GitHub Actions

Create `.github/workflows/deploy.yml`:

```yaml
name: Deploy to Cloudflare

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: '18'
      - run: npm ci
      - run: npm run typecheck
      - run: npm run build
      - uses: cloudflare/wrangler-action@v3
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

Add `CLOUDFLARE_API_TOKEN` to GitHub repository secrets.

## Troubleshooting

### "Durable Object binding not found"
→ Run `wrangler deploy` to create migrations

### "AI model not found"
→ Verify Workers AI is enabled on your account

### "WebSocket upgrade failed"
→ Check that Durable Object is properly initialized

### "Build failed"
→ Run `npm run typecheck` to see TypeScript errors

### "Account ID required"
→ Add your account ID to `wrangler.toml`

## Next Steps After Deployment

1. **Monitor**: Watch logs for errors
2. **Test**: Run comprehensive WebSocket tests
3. **Optimize**: Profile AI response times
4. **Secure**: Add authentication and rate limiting
5. **Scale**: Monitor usage and adjust limits

## Support Resources

- [Cloudflare Workers Docs](https://developers.cloudflare.com/workers/)
- [Durable Objects Guide](https://developers.cloudflare.com/durable-objects/)
- [Workers AI Documentation](https://developers.cloudflare.com/workers-ai/)
- [Wrangler CLI Docs](https://developers.cloudflare.com/workers/wrangler/)
- [Community Discord](https://discord.cloudflare.com)

---

**Deployment Checklist Complete! 🚀**

Last Updated: 2025-01-15
Version: 1.0.0
