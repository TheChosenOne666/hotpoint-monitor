const ai = require('./ai');

async function run() {
  const title = 'New breakthrough in AI code generation';
  const content = 'Researchers released an advanced model that dramatically reduces hallucinations.';
  const keyword = 'AI';
  const res = await ai.analyzeContent(title, content, keyword);
  console.log('AI analyze result:', res);
}

run().catch(err => { console.error(err); process.exit(1); });
