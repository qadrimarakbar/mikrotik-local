require('dotenv').config();
const { RouterOSAPI } = require('node-routeros');
const fs = require('fs').promises;
const axios = require('axios');

const mikrotikBaseUrl = process.env.API_URL;
const token = process.env.API_TOKEN;

const mikrotikUser = process.env.USER;
const mikrotikPassword = process.env.PASSWORD;
const mikrotikDelay = process.env.DELAY || 3000; // Delay in milliseconds


// --- Konfigurasi ---
const ROUTEROS_CONFIG = {
    host: '103.79.155.158', // Ganti dengan IP RouterOS Anda
    user: mikrotikUser, // Ganti dengan username RouterOS Anda
    password: mikrotikPassword, // Ganti dengan password RouterOS Anda
    port: 8728,
    keepalive: true
};

// File untuk menyimpan riwayat log kumulatif
function CumulativeLogFilePath() {
    // const today = new Date();

    // const year = today.getFullYear();
    // const month = String(today.getMonth() + 1).padStart(2, '0');
    // const day = String(today.getDate()).padStart(2, '0');

    return `cumulative_pppoe_connected_logs/data.json`;
}

// --- Fungsi Pembantu (Sama seperti sebelumnya) ---

async function loadLogsFromFile(filePath) {
    try {
        const data = await fs.readFile(filePath, 'utf8');
        console.log(`Berhasil memuat riwayat log dari ${filePath}.`);
        return JSON.parse(data);
    } catch (error) {
        if (error.code === 'ENOENT') {
            console.log(`File riwayat log (${filePath}) tidak ditemukan. Membuat yang baru.`);
            // Buat file kosong dengan array kosong
            await fs.writeFile(filePath, JSON.stringify([], null, 2), 'utf8');
        } else {
            console.error(`Gagal memuat riwayat log dari ${filePath}:`, error);
        }
        return [];
    }
}

async function saveLogsToFile(logs, filePath) {
    try {
        const trimmedLogs = logs.slice(-50);
        console.log(`Menyimpan ${trimmedLogs.length} entri log ke ${filePath}.`);
        await fs.writeFile(filePath, JSON.stringify(trimmedLogs, null, 2), 'utf8');
        console.log(`Berhasil menyimpan riwayat log terbaru ke ${filePath}.`);
    } catch (error) {
        console.error(`Gagal menyimpan riwayat log ke ${filePath}:`, error);
    }
}

function findNewLogEntries(newLogs, oldLogs) {
    const oldLogStrings = new Set(oldLogs.map(log => JSON.stringify(log)));
    const brandNewLogs = newLogs.filter(log => {
        return !oldLogStrings.has(JSON.stringify(log));
    });

    console.log(oldLogs.length, 'oldLogs');
    console.log(brandNewLogs.length, 'brandNewLogs');

    return brandNewLogs;
}

async function sendToApi(newLogEntries = []) {
    console.log('Send to API..');
    // return false;

    let apiMessage = '⚠️ Mikrotik Log:\n\n';

    for (const logEntry of newLogEntries) {
        const messageText = logEntry.message ? logEntry.message.toLowerCase() : '';
        let icon = '';

        // Menentukan ikon berdasarkan isi pesan
        if (messageText.includes('disconnected')) {
            icon = '🔴 '; // Ikon merah untuk disconnected
        } else if (messageText.includes('connected')) { // Asumsi jika tidak disconnected, maka connected (berdasarkan filter awal)
            icon = '🟢 '; // Ikon hijau untuk connected
        } else {
            icon = '⚪ '; // Ikon default jika tidak keduanya (misal, jika filter awal lebih luas)
        }

        // Menambahkan ikon ke pesan
        apiMessage += `${icon}[${logEntry.time}] ${logEntry.message}\n`;
    }

    // const url = `${mikrotikBaseUrl}/mikrotik/send/log/mikrotik`;
    // const data = {
    //     message: apiMessage,
    // };

    // const config = {
    //     headers: {
    //         'Content-Type': 'application/json',
    //         'Authorization': `Bearer ${token}`,
    //     },
    // };

    // try {
    //     const response = await axios.post(url, data, config);
    //     console.log('✅ Response:', response.data);
    // } catch (error) {
    //     console.error('❌ Error:', error.response?.data || error.message);
    // }
}

// --- Fungsi Utama yang Dimodifikasi ---
var IsRun = false;
async function processRouterOSLogsCumulative() {
    IsRun = true;
    let conn;
    try {
        // 1. Memuat riwayat log kumulatif yang disimpan sebelumnya
        const cumulativeLogs = await loadLogsFromFile(CumulativeLogFilePath());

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

        // 2. Filter log: topics mengandung 'pppoe' DAN message mengandung 'connected'
        const currentFilteredLogs = response.filter(logEntry => {
            const topics = logEntry.topics ? logEntry.topics.toLowerCase() : '';
            const message = logEntry.message ? logEntry.message.toLowerCase() : '';
            return topics.includes('pppoe') && message.includes('connected');
        });

        console.log(`Ditemukan ${currentFilteredLogs.length} entri log yang cocok dengan kriteria 'pppoe' dan 'connected'.`);

        // 3. Membandingkan log yang difilter saat ini dengan riwayat kumulatif
        // Urutkan currentFilteredLogs agar perbandingan konsisten
        const sortedCurrentFilteredLogs = currentFilteredLogs.sort((a, b) => {
            return new Date(a.time).getTime() - new Date(b.time).getTime();
        });

        const newLogEntries = findNewLogEntries(sortedCurrentFilteredLogs, cumulativeLogs);

        if (newLogEntries.length > 0) {
            console.log(`\n--- DITEMUKAN ${newLogEntries.length} ENTRI LOG BARU 'pppoe connected': ---`);

            // 4. Menambahkan entri log baru ke riwayat kumulatif
            cumulativeLogs.push(...newLogEntries);
            // Opsional: Urutkan kembali seluruh riwayat kumulatif jika diperlukan
            cumulativeLogs.sort((a, b) => {
                return new Date(a.time).getTime() - new Date(b.time).getTime();
            });

            // 5. Menyimpan riwayat kumulatif yang diperbarui
            await saveLogsToFile(cumulativeLogs, CumulativeLogFilePath());

            // send to API
            await sendToApi(newLogEntries);
        } else {
            console.log('\nTidak ada entri log baru yang cocok dengan kriteria ditemukan sejak terakhir kali.');
        }

        IsRun = false;
    } catch (err) {
        console.error('❌ Terjadi kesalahan selama proses log kumulatif:', err);
    } finally {
        if (conn && conn.connected) {
            await conn.close();
            console.log('Koneksi RouterOS ditutup.');
        }

        IsRun = false;
    }
}

// Panggil fungsi utama
processRouterOSLogsCumulative();
setInterval(() => {
    if (!IsRun) {
        processRouterOSLogsCumulative();
    }
}, mikrotikDelay)
