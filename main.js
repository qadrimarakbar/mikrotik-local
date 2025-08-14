require('dotenv').config();
const { RouterOSAPI } = require('node-routeros');
const fs = require('fs').promises;
const axios = require('axios');

const mikrotikBaseUrl = process.env.API_URL;
const token = process.env.API_TOKEN;

const mikrotikHost = process.env.MIKROTIK_HOST;
const mikrotikUser = process.env.MIKROTIK_USER;
const mikrotikPassword = process.env.MIKROTIK_PASSWORD;
const mikrotikDelay = process.env.MIKROTIK_DELAY || 3000;

// --- Konfigurasi ---
var IsRun = false;
const ROUTEROS_CONFIG = {
    host: mikrotikHost,
    user: mikrotikUser,
    password: mikrotikPassword,
    port: 8728,
    keepalive: true
};

const excludedNames = [
];

async function main() {
    IsRun = true;
    let conn;
    try {

        console.log('Menghubungkan ke RouterOS...');
        conn = new RouterOSAPI(ROUTEROS_CONFIG);
        await conn.connect();
        console.log('Berhasil terhubung.');

        console.log('Mengambil semua data log yang tersedia dari RouterOS...');
        const response = await conn.write('/log/print', [
            '.proplist=time,topics,message'
        ]);

        if (response.length === 0) {
            console.log('Tidak ada entri log yang ditemukan dari RouterOS.');
            return;
        }

        console.log(`Ditemukan ${response.length} total entri log dari RouterOS.`);

        const currentFilteredLogs = response.filter(logEntry => {
            const topics = logEntry.topics ? logEntry.topics.toLowerCase() : '';
            const message = logEntry.message ? logEntry.message.toLowerCase() : '';
            return topics.includes('pppoe') && message.includes('connected');
        });

        console.log(`Ditemukan ${currentFilteredLogs.length} entri log yang cocok dengan kriteria 'pppoe' dan 'connected'.`);

        const lastMessages = {};

        currentFilteredLogs.forEach(log => {
            // Ekstrak nama koneksi dan status
            const match = log.message.match(/^<([^>]+)>: (.+)$/);
            if (match) {
                const name = match[1];      // contoh: pppoe-KA.ENDANG
                const status = match[2];    // contoh: connected / disconnected
                const time = log.time;      // contoh: 11:22:10

                // Skip jika nama ada di daftar exclude
                if (excludedNames.includes(name)) {
                    return;
                }

                // Simpan status dan waktu terakhir
                lastMessages[name] = {
                    status: status,
                    time: time
                };
            }
        });

        console.log(lastMessages);

        // Cetak hasil akhir
        var messages = [];
        for (const [name, data] of Object.entries(lastMessages)) {
            if (data.status.includes('disconnected')) {
                // console.log(`<${name}>: ${data.status} at ${data.time}`);
                messages.push(`<${name}>: ${data.status} at ${data.time}`);
            }
        }

        if (messages.length > 0) {
            console.log('Mengirim pesan ke API...');
            console.log('Pesan yang akan dikirim:', messages.length, 'entri');
            // Kirim pesan ke API
            const apiMessage = messages.join('\n');
            const url = `${mikrotikBaseUrl}/mikrotik/send/log/mikrotik`;
            const data = { message: apiMessage };
            const config = {
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                },
            };

            try {
                const response = await axios.post(url, data, config);
                console.log('✅ Response:', response.data);
            } catch (error) {
                console.error('❌ Error:', error.response?.data || error.message);
            }
        } else {
            console.log('Tidak ada entri log yang cocok dengan kriteria disconnected.');
        }

    } catch (err) {
        console.error('❌ Terjadi kesalahan:', err);

        IsRun = false;
    } finally {
        if (conn && conn.connected) {
            await conn.close();
            console.log('Koneksi RouterOS ditutup.');
        }

        IsRun = false;
    }
}


main();
setInterval(() => {
    if (!IsRun) {
        main();
    }
}, mikrotikDelay);