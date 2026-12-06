// pm2 process file: keeps Glow-Up running and restarts it after a crash or reboot.
module.exports = {
  apps: [{
    name: 'glowup',
    script: 'server/index.js',
    cwd: __dirname + '/..',
    env: {
      NODE_ENV: 'production',
      PORT: '8787',
      GLOWUP_TRUST_PROXY: '1',
      GLOWUP_ENV: process.env.GLOWUP_ENV || `${process.env.HOME}/glowup.env`,
    },
    max_memory_restart: '400M',
    kill_timeout: 5000,
  }],
};
