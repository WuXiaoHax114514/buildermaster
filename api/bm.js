/* Vercel 入口：把所有 /api/* 都交给同一个函数处理 */
module.exports = require('../server/lib/handler.js');
