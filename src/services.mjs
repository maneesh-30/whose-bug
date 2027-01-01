// Services an app can depend on. `json` pages publish open incidents as data, `page` ones are read as text.
// `brief` pages publish a one-line status, plus a long list of incidents that is only read when something is wrong.
// `feed` pages publish open problems in their own format, which status.mjs turns into the common one.
// `bare` addresses can hold a customer's own names, so only the company's part is kept.
// pkg: package names. host: API addresses. env: setting names. id: the name used in code.
const S = (id, name, status, groups, { pkg = [], host = [], env = [], page = false, brief = false, feed = null, bare = false } = {}) =>
  ({ id, name, status, groups, pkg, host, env: env.length ? env : [id.toUpperCase().replace(/-/g, '_')], json: !page, brief, feed, bare });

export const SERVICES = [
  S('openai', 'OpenAI', 'https://status.openai.com', ['ai', 'voice'], { pkg: ['openai', '@ai-sdk/openai', 'langchain-openai', '@langchain/openai'], host: ['api.openai.com'], brief: true }),
  S('anthropic', 'Anthropic', 'https://status.claude.com', ['ai'], { pkg: ['anthropic', '@anthropic-ai/sdk', '@ai-sdk/anthropic', 'langchain-anthropic'], host: ['api.anthropic.com'] }),
  S('openrouter', 'OpenRouter', 'https://status.openrouter.ai', ['ai'], { pkg: ['@openrouter/ai-sdk-provider'], host: ['openrouter.ai'], page: true }),
  S('groq', 'Groq', 'https://groqstatus.com', ['ai'], { pkg: ['groq', 'groq-sdk', '@ai-sdk/groq', 'langchain-groq'], host: ['api.groq.com'], brief: true }),
  S('mistral', 'Mistral AI', 'https://status.mistral.ai', ['ai'], { pkg: ['mistralai', '@mistralai/mistralai', '@ai-sdk/mistral'], host: ['api.mistral.ai'] }),
  S('cohere', 'Cohere', 'https://status.cohere.com', ['ai', 'search'], { pkg: ['cohere', 'cohere-ai'], host: ['api.cohere.com', 'api.cohere.ai'], brief: true }),
  S('voyage', 'Voyage AI', 'https://voyageai-status.statuspage.io', ['ai', 'search'], { pkg: ['voyageai'], host: ['api.voyageai.com'] }),
  S('deepgram', 'Deepgram', 'https://status.deepgram.com', ['voice'], { pkg: ['deepgram-sdk', '@deepgram/sdk', 'livekit-plugins-deepgram', '@livekit/agents-plugin-deepgram'], host: ['api.deepgram.com', 'agent.deepgram.com'] }),
  S('elevenlabs', 'ElevenLabs', 'https://status.elevenlabs.io', ['voice'], { pkg: ['elevenlabs', '@elevenlabs/elevenlabs-js', 'livekit-plugins-elevenlabs'], host: ['api.elevenlabs.io'], brief: true }),
  S('assemblyai', 'AssemblyAI', 'https://status.assemblyai.com', ['voice'], { pkg: ['assemblyai'], host: ['api.assemblyai.com'] }),
  S('livekit', 'LiveKit', 'https://status.livekit.io', ['voice', 'call'], { pkg: ['livekit', 'livekit-agents', 'livekit-api', 'livekit-client', 'livekit-server-sdk', '@livekit/components-react', '@livekit/agents'], host: ['livekit.cloud'] }),
  S('daily', 'Daily', 'https://status.daily.co', ['call', 'voice'], { pkg: ['@daily-co/daily-js', 'daily-python'], host: ['api.daily.co'], env: ['DAILY_API'] }),
  S('zoom', 'Zoom', 'https://www.zoomstatus.com', ['call'], { pkg: ['@zoom/meetingsdk', '@zoom/videosdk'], host: ['api.zoom.us', 'zoom.us/oauth'] }),
  S('twilio', 'Twilio', 'https://status.twilio.com', ['sms', 'call', 'voice'], { pkg: ['twilio', '@twilio/voice-sdk'], host: ['api.twilio.com', 'verify.twilio.com'] }),
  S('sendgrid', 'SendGrid', 'https://status.sendgrid.com', ['email'], { pkg: ['sendgrid', '@sendgrid/mail', '@sendgrid/client'], host: ['api.sendgrid.com', 'smtp.sendgrid.net'] }),
  S('resend', 'Resend', 'https://resend-status.com', ['email'], { pkg: ['resend'], host: ['api.resend.com', 'smtp.resend.com'], brief: true }),
  S('razorpay', 'Razorpay', 'https://status.razorpay.com', ['pay'], { pkg: ['razorpay'], host: ['api.razorpay.com', 'checkout.razorpay.com'], page: true }),
  S('stripe', 'Stripe', 'https://www.stripestatus.com', ['pay'], { pkg: ['stripe', '@stripe/stripe-js', '@stripe/react-stripe-js'], host: ['api.stripe.com', 'js.stripe.com'] }),
  S('plaid', 'Plaid', 'https://status.plaid.com', ['pay'], { pkg: ['plaid', 'plaid-python', 'react-plaid-link'], host: ['production.plaid.com', 'sandbox.plaid.com'], brief: true }),
  S('clerk', 'Clerk', 'https://status.clerk.com', ['auth'], { pkg: ['@clerk/nextjs', '@clerk/clerk-react', '@clerk/express', '@clerk/backend', 'clerk-backend-api'], host: ['api.clerk.com', 'api.clerk.dev'], brief: true }),
  S('supabase', 'Supabase', 'https://status.supabase.com', ['db', 'auth', 'files'], { pkg: ['supabase', '@supabase/supabase-js', '@supabase/ssr'], host: ['supabase.co'], brief: true }),
  S('mongodb', 'MongoDB Atlas', 'https://status.mongodb.com', ['db'], { host: ['mongodb.net'], env: ['MONGODB_ATLAS'] }),
  S('upstash', 'Upstash', 'https://status.upstash.com', ['db', 'jobs'], { pkg: ['@upstash/redis', '@upstash/ratelimit', '@upstash/qstash', 'upstash-redis'], host: ['upstash.io'] }),
  S('pinecone', 'Pinecone', 'https://status.pinecone.io', ['search', 'ai'], { pkg: ['pinecone', 'pinecone-client', '@pinecone-database/pinecone'], host: ['api.pinecone.io', 'pinecone.io'] }),
  S('algolia', 'Algolia', 'https://status.algolia.com', ['search'], { pkg: ['algoliasearch', 'react-instantsearch'], host: ['algolia.net', 'algolianet.com'], page: true }),
  S('confluent', 'Confluent Cloud', 'https://status.confluent.cloud', ['jobs'], { pkg: ['confluent-kafka', '@confluentinc/kafka-javascript'], host: ['confluent.cloud'] }),
  S('cloudinary', 'Cloudinary', 'https://status.cloudinary.com', ['files'], { pkg: ['cloudinary', 'next-cloudinary'], host: ['api.cloudinary.com', 'res.cloudinary.com'] }),
  S('mapbox', 'Mapbox', 'https://status.mapbox.com', ['map'], { pkg: ['mapbox-gl', '@mapbox/mapbox-sdk'], host: ['api.mapbox.com'] }),
  S('github', 'GitHub', 'https://www.githubstatus.com', ['repo', 'auth'], { pkg: ['@octokit/rest', 'octokit', '@octokit/app', 'PyGithub'], host: ['api.github.com', 'github.com/login/oauth'], env: ['GITHUB_TOKEN', 'GITHUB_APP', 'GITHUB_CLIENT', 'GITHUB_ID'] }),
  S('slack', 'Slack', 'https://slack-status.com', ['chat'], { pkg: ['@slack/web-api', '@slack/bolt', 'slack-sdk', 'slack_sdk', 'slack-bolt'], host: ['slack.com/api', 'hooks.slack.com'], feed: { kind: 'slack', url: 'https://slack-status.com/api/v2.0.0/current' } }),
  S('discord', 'Discord', 'https://discordstatus.com', ['chat'], { pkg: ['discord.js', 'discord.py'], host: ['discord.com/api'] }),
  S('notion', 'Notion', 'https://www.notion-status.com', ['docs'], { pkg: ['@notionhq/client', 'notion-client'], host: ['api.notion.com'], brief: true }),
  S('linear', 'Linear', 'https://linearstatus.com', ['docs'], { pkg: ['@linear/sdk'], host: ['api.linear.app'], brief: true }),
  S('jira', 'Jira', 'https://jira-software.status.atlassian.com', ['docs'], { pkg: ['jira', 'jira.js', 'atlassian-python-api'], host: ['atlassian.net', 'api.atlassian.com'] }),
  S('airtable', 'Airtable', 'https://status.airtable.com', ['db', 'docs'], { pkg: ['airtable', 'pyairtable'], host: ['api.airtable.com'] }),
  S('hubspot', 'HubSpot', 'https://status.hubspot.com', ['docs', 'email'], { pkg: ['@hubspot/api-client', 'hubspot-api-client'], host: ['api.hubapi.com'] }),
  S('intercom', 'Intercom', 'https://www.intercomstatus.com', ['chat'], { pkg: ['intercom-client', '@intercom/messenger-js-sdk', 'react-use-intercom'], host: ['api.intercom.io', 'widget.intercom.io'], page: true }),
  S('sentry', 'Sentry', 'https://status.sentry.io', ['watch'], { pkg: ['sentry-sdk', '@sentry/node', '@sentry/nextjs', '@sentry/react', '@sentry/browser'], host: ['ingest.sentry.io', 'sentry.io/api'] }),
  S('posthog', 'PostHog', 'https://www.posthogstatus.com', ['watch'], { pkg: ['posthog', 'posthog-js', 'posthog-node'], host: ['i.posthog.com', 'app.posthog.com'], page: true }),
  S('datadog', 'Datadog', 'https://status.datadoghq.com', ['watch'], { pkg: ['dd-trace', 'ddtrace', '@datadog/browser-rum', '@datadog/datadog-api-client'], host: ['api.datadoghq.com', 'datadoghq.com/api'], env: ['DATADOG', 'DD_API'], page: true }),
  S('vercel', 'Vercel', 'https://www.vercel-status.com', ['host'], { pkg: ['@vercel/analytics', '@vercel/blob', '@vercel/kv', '@vercel/postgres'], host: ['api.vercel.com', 'vercel-storage.com'], env: ['VERCEL_TOKEN', 'BLOB_READ_WRITE'] }),
  S('netlify', 'Netlify', 'https://www.netlifystatus.com', ['host'], { pkg: ['@netlify/functions', '@netlify/blobs'], host: ['api.netlify.com'] }),
  S('render', 'Render', 'https://status.render.com', ['host', 'db'], { host: ['api.render.com', 'render.com/deploy', 'onrender.com'], env: ['RENDER_API'] }),
  S('cloudflare', 'Cloudflare', 'https://www.cloudflarestatus.com', ['host', 'files'], { pkg: ['wrangler', '@cloudflare/workers-types', 'cloudflare'], host: ['api.cloudflare.com', 'r2.cloudflarestorage.com', 'challenges.cloudflare.com'] }),
  S('mailgun', 'Mailgun', 'https://status.mailgun.com', ['email'], { pkg: ['mailgun.js', 'mailgun-js'], host: ['api.mailgun.net', 'api.eu.mailgun.net'] }),
  S('postmark', 'Postmark', 'https://status.postmarkapp.com', ['email'], { pkg: ['postmark', 'postmarker'], host: ['api.postmarkapp.com'], page: true }),
  S('workos', 'WorkOS', 'https://status.workos.com', ['auth'], { pkg: ['@workos-inc/node', '@workos-inc/authkit-nextjs', 'workos'], host: ['api.workos.com'] }),
  S('pusher', 'Pusher', 'https://status.pusher.com', ['chat', 'jobs'], { pkg: ['pusher', 'pusher-js'], host: ['pusher.com'] }),
  S('ably', 'Ably', 'https://status.ably.com', ['chat', 'jobs'], { pkg: ['ably'], host: ['rest.ably.io', 'realtime.ably.io'] }),
  S('contentful', 'Contentful', 'https://www.contentfulstatus.com', ['docs', 'files'], { pkg: ['contentful', 'contentful-management'], host: ['cdn.contentful.com', 'api.contentful.com'] }),
  S('sanity', 'Sanity', 'https://status.sanity.io', ['docs', 'files'], { pkg: ['@sanity/client', 'next-sanity'], host: ['api.sanity.io', 'cdn.sanity.io'] }),
  S('shopify', 'Shopify', 'https://www.shopifystatus.com', ['pay'], { pkg: ['@shopify/shopify-api', '@shopify/hydrogen'], host: ['myshopify.com'] }),
  S('mux', 'Mux', 'https://status.mux.com', ['files', 'call'], { pkg: ['@mux/mux-node', '@mux/mux-player-react'], host: ['api.mux.com', 'stream.mux.com'], env: ['MUX_TOKEN'] }),
  S('launchdarkly', 'LaunchDarkly', 'https://status.launchdarkly.com', ['watch'], { pkg: ['@launchdarkly/node-server-sdk', 'launchdarkly-js-client-sdk', 'launchdarkly-react-client-sdk'], host: ['app.launchdarkly.com'] }),
  S('flagsmith', 'Flagsmith', 'https://status.flagsmith.com', ['watch'], { pkg: ['@flagsmith/flagsmith', 'flagsmith', 'flagsmith-nodejs'], host: ['api.flagsmith.com'] }),
  S('digitalocean', 'DigitalOcean', 'https://status.digitalocean.com', ['host', 'files'], { host: ['api.digitalocean.com', 'digitaloceanspaces.com'] }),
  S('together', 'Together AI', 'https://status.together.ai', ['ai'], { pkg: ['together-ai', 'together', '@ai-sdk/togetherai'], host: ['api.together.xyz', 'api.together.ai'], page: true }),
  S('perplexity', 'Perplexity', 'https://status.perplexity.com', ['ai', 'search'], { pkg: ['@ai-sdk/perplexity'], host: ['api.perplexity.ai'], brief: true }),
  S('neon', 'Neon', 'https://neonstatus.com', ['db'], { pkg: ['@neondatabase/serverless'], host: ['neon.tech'], page: true }),
  S('aws', 'AWS', 'https://health.aws.amazon.com/health/status', ['files', 'db', 'host', 'jobs'], { pkg: ['aws-sdk', 'boto3', '@aws-sdk/client-s3', '@aws-sdk/s3-request-presigner', '@aws-sdk/client-dynamodb', '@aws-sdk/lib-dynamodb', '@aws-sdk/client-ses', '@aws-sdk/client-sqs', '@aws-sdk/client-sns', '@aws-sdk/client-lambda', '@aws-sdk/client-bedrock-runtime'], host: ['amazonaws.com'], bare: true, feed: { kind: 'aws', url: 'https://health.aws.amazon.com/public/currentevents' } }),
  S('firebase', 'Firebase', 'https://status.firebase.google.com', ['auth', 'db', 'files', 'chat', 'host'], { pkg: ['firebase', 'firebase-admin', '@react-native-firebase/app'], host: ['firebaseio.com', 'fcm.googleapis.com', 'identitytoolkit.googleapis.com'], bare: true, feed: { kind: 'google', url: 'https://status.firebase.google.com/incidents.json' } }),
  S('google-cloud', 'Google Cloud', 'https://status.cloud.google.com', ['files', 'db', 'host', 'jobs'], { pkg: ['@google-cloud/storage', '@google-cloud/firestore', '@google-cloud/pubsub', '@google-cloud/bigquery', '@google-cloud/tasks', 'google-cloud-storage', 'google-cloud-firestore', 'google-cloud-pubsub', 'google-cloud-bigquery'], host: ['storage.googleapis.com', 'pubsub.googleapis.com', 'bigquery.googleapis.com'], bare: true, feed: { kind: 'google', url: 'https://status.cloud.google.com/incidents.json' } }),
  S('azure-openai', 'Azure OpenAI', 'https://azure.status.microsoft/en-us/status', ['ai'], { pkg: ['@azure/openai', '@ai-sdk/azure'], host: ['openai.azure.com'], bare: true, feed: { kind: 'azure', url: 'https://rssfeed.azure.status.microsoft/en-us/status/feed/' } }),
  S('auth0', 'Auth0', 'https://status.auth0.com', ['auth'], { pkg: ['auth0', 'auth0-js', '@auth0/auth0-react', '@auth0/auth0-spa-js', '@auth0/nextjs-auth0', 'express-openid-connect'], host: ['auth0.com'], bare: true, feed: { kind: 'auth0', url: 'https://status.auth0.com' } }),
];

/** Common services we can recognise but not check yet, and the kind of job each does. Naming them is better than staying silent. */
export const SEEN = [
  ['Google Gemini', /@google\/(genai|generative-ai)|google-generativeai|GEMINI_API_KEY|generativelanguage\.googleapis\.com/, ['ai']],
  ['Hugging Face', /@huggingface\/inference|huggingface_hub|api-inference\.huggingface\.co/, ['ai']], ['Replicate', /["']replicate["']|REPLICATE_API/, ['ai', 'files']],
  ['Cartesia', /cartesia/i, ['voice']], ['PayPal', /@paypal\/|PAYPAL_/, ['pay']], ['Braintrust', /["']braintrust["']|BRAINTRUST_API/, ['watch']],
  ['Google Maps', /@googlemaps\/|maps\.googleapis\.com/, ['map']], ['OpenWeather', /api\.openweathermap\.org/, []],
];

/** Databases that could live anywhere. We can say one is used, but not whether its host has a problem. */
export const DATABASES = [
  ['a Postgres database', /["']pg["']|\bpsycopg|\basyncpg\b|postgres(ql)?:\/\/|["']postgres["']/, ['db']], ['a MySQL database', /["']mysql2?["']|\bpymysql\b|mysql:\/\//i, ['db']],
  ['a MongoDB database', /["']mongo(db|ose)["']|\bpymongo\b|mongodb(\+srv)?:\/\//, ['db']], ['a Redis database', /["']ioredis["']|["']redis["']|\bredis\.Redis\b|rediss?:\/\//, ['db', 'jobs']],
  ['a database', /\bDATABASE_URL\b|["']@prisma\/client["']|["']drizzle-orm|["']sequelize["']|\bsqlalchemy\b/, ['db']],
];

// Everyday words people use, and the kind of service each points to.
export const WORDS = {
  voice: /\b(voice|speech|speak(s|ing)?|spoken|audio|sound|mic(rophone)?|transcri\w*|caption\w*|tts|stt|listen\w*|talk\w*|hear\w*)\b/i,
  call: /\b(calls?|calling|video|meeting|rooms?|join(ing)?|dial\w*)\b/i,
  ai: /\b(ai|llm|gpt|model|chat ?bot|bot|answers?|repl(y|ies)|generat\w*|prompt\w*|agent|completion\w*)\b/i,
  pay: /\b(pay\w*|upi|checkout|cards?|refund\w*|billing|invoice\w*|subscription\w*|purchase\w*|order\w*)\b/i,
  sms: /\b(sms|otp|text messages?|whatsapp|verification code)\b/i,
  email: /\b(e-?mails?|mail|inbox|newsletter|password reset)\b/i,
  auth: /\b(log ?in|log ?ins|sign ?in|sign ?up|auth\w*|password|session)\b/i,
  db: /\b(database|db|data|sav(e|ing)|load(s|ing)?|quer(y|ies)|records?|postgres|sql)\b/i,
  search: /\b(search\w*|find(s|ing)?|embedding\w*|results?)\b/i,
  files: /\b(upload\w*|images?|photos?|files?|storage|videos?)\b/i,
  host: /\b(deploy\w*|site|website|page|server|502|503|504|down|slow|hosting)\b/i,
  jobs: /\b(queue\w*|jobs?|kafka|events?|background)\b/i,
  chat: /\b(slack|discord|messages?|notifications?)\b/i,
  docs: /\b(docs?|tickets?|issues?|crm|contacts?)\b/i,
  map: /\b(maps?|location|directions|geocod\w*)\b/i,
  repo: /\b(repos?|repository|commits?|pull requests?|github)\b/i,
  watch: /\b(analytics|error tracking|monitoring|logs?|metrics)\b/i,
};
