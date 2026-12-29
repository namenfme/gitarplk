/**
 * Reads score files on the server. They come from strangers, and a crafted
 * one can keep a program busy for hours or make it ask for more memory than
 * there is. So every file is read in a thread of its own (score-worker.mjs)
 * with little memory and little time. If it runs out of either, the thread is
 * stopped and the file refused, and nobody else on the site notices.
 */

const path = require('path');
const { Worker } = require('worker_threads');

const SECONDS = 8; // the longest real tab takes well under one
const MEMORY = { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 32 };

/** @returns {(source: { format, file }, song?: object) => Promise<{ facts, words }>} */
function createReader({ publicDir, scoresDir, seconds = SECONDS }) {
    let turn = Promise.resolve();

    function read({ format, file }, song) {
        return new Promise((resolve, reject) => {
            const worker = new Worker(path.join(__dirname, 'score-worker.mjs'), {
                workerData: { publicDir, file: path.join(scoresDir, path.basename(file)), format, song },
                resourceLimits: MEMORY,
            });
            const finish = (settle, value) => {
                clearTimeout(timer);
                worker.terminate();
                settle(value);
            };
            const refuse = () => finish(reject, new Error('it is damaged or far too large'));
            const timer = setTimeout(refuse, seconds * 1000);
            worker.once('message', ({ error, ...result }) => (error ? finish(reject, new Error(error)) : finish(resolve, result)));
            worker.once('error', refuse); // out of memory
            worker.once('exit', refuse);
        });
    }

    // One file at a time, so that many uploads at once cannot add up.
    return (source, song) => {
        const result = turn.then(() => read(source, song));
        turn = result.catch(() => {});
        return result;
    };
}

module.exports = { createReader };
