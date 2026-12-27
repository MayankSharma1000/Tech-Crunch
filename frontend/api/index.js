// Vercel runs this file as a function. vercel.json sends every /api request
// here, and the Express app in backend/ answers it.
import handler from '../../backend/src/serverless.js';

export default handler;
