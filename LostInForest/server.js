const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3333;
const HOST = '127.0.0.1';

const MIME_TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpg',
    '.gif': 'image/gif',
};

const server = http.createServer((req, res) => {
    console.log(`Request: ${req.url}`);
    
    // Serve from the directory where server.js is located
    let safePath = path.normalize(req.url).replace(/^(\.\.[\/\\])+/, '');
    let filePath = path.join(__dirname, safePath);
    
    if (req.url === '/' || req.url === '') {
        filePath = path.join(__dirname, 'index.html');
    }

    const extname = path.extname(filePath);
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                // Try serving 404.html if it exists, otherwise plain text
                const path404 = path.join(__dirname, '404.html');
                fs.readFile(path404, (err404, content404) => {
                    if (err404) {
                        res.writeHead(404);
                        res.end('404 File Not Found (and custom 404 missing)', 'utf-8');
                    } else {
                        res.writeHead(404, { 'Content-Type': 'text/html' });
                        res.end(content404, 'utf-8');
                    }
                });
            } else {
                res.writeHead(500);
                res.end('Sorry, check with the site admin for error: ' + error.code + ' ..\n');
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

server.listen(PORT, HOST, () => {
    console.log(`Server running at http://localhost:${PORT}/ or http://127.0.0.1:${PORT}/`);
    console.log('Press Ctrl+C to stop.');
});
