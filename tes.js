const { RouterOSAPI } = require('node-routeros');
const fs = require('fs').promises;

// --- Konfigurasi ---
const ROUTEROS_CONFIG = {
    host: '103.79.155.158', // Ganti dengan IP RouterOS Anda
    user: 'qadri', // Ganti dengan username RouterOS Anda
    password: 'qadrimen', // Ganti dengan password RouterOS Anda
    port: 8728,
    keepalive: true
};

// File untuk menyimpan riwayat log kumulatif
const CUMULATIVE_LOG_FILE_PATH = 'cumulative_pppoe_connected_logs.json';

// --- Fungsi Pembantu (Sama seperti sebelumnya) ---

async function loadLogsFromFile(filePath) {
    try {
        const data = await fs.readFile(filePath, 'utf8');
        console.log(`Berhasil memuat riwayat log dari ${filePath}.`);
        return JSON.parse(data);
    } catch (error) {
        if (error.code === 'ENOENT') {
            console.log(`File riwayat log (${filePath}) tidak ditemukan. Membuat yang baru.`);
        } else {
            console.error(`Gagal memuat riwayat log dari ${filePath}:`, error);
        }
        return [];
    }
}

async function saveLogsToFile(logs, filePath) {
    try {
        await fs.writeFile(filePath, JSON.stringify(logs, null, 2), 'utf8');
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
    return brandNewLogs;
}

// --- Fungsi Utama yang Dimodifikasi ---
var IsRun = false;
async function processRouterOSLogsCumulative() {
    IsRun = true;
    let conn;
    try {
        // 1. Memuat riwayat log kumulatif yang disimpan sebelumnya
        const cumulativeLogs = await loadLogsFromFile(CUMULATIVE_LOG_FILE_PATH);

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
            for (const logEntry of newLogEntries) {
                console.log(`Waktu: ${logEntry.time}, Topik: ${logEntry.topics}, Pesan: ${logEntry.message}`);
            }
            console.log('--------------------------------------------------');

            // 4. Menambahkan entri log baru ke riwayat kumulatif
            cumulativeLogs.push(...newLogEntries);
            // Opsional: Urutkan kembali seluruh riwayat kumulatif jika diperlukan
            cumulativeLogs.sort((a, b) => {
                return new Date(a.time).getTime() - new Date(b.time).getTime();
            });

            // 5. Menyimpan riwayat kumulatif yang diperbarui
            await saveLogsToFile(cumulativeLogs, CUMULATIVE_LOG_FILE_PATH);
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
}, 10000)
