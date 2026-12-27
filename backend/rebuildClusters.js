// Regroups recent news into stories without running a full ingestion.
require('dotenv').config();

const mongoose = require('mongoose');
const connectDB = require('./src/config/database');
const { groupRecentNews } = require('./src/services/storyGroupingService');

connectDB()
    .then(groupRecentNews)
    .then(result => console.log('Stories regrouped:', result))
    .catch(error => {
        console.error('Regrouping failed:', error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
