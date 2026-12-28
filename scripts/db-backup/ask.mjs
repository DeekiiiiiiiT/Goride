/** Reads one pasted line and shows only stars. */
export function ask(question) {
  process.stdout.write(question);
  return new Promise((resolve) => {
    let text = '';
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8').resume();
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === '\u0003') process.exit(1);
        if (c === '\r' || c === '\n') {
          process.stdin.off('data', onData).pause();
          process.stdout.write('\n');
          return resolve(text.trim());
        }
        if (c === '\b' || c === '\u007f') {
          if (text) process.stdout.write('\b \b');
          text = text.slice(0, -1);
        } else if (c >= ' ') {
          text += c;
          process.stdout.write('*');
        }
      }
    };
    process.stdin.on('data', onData);
  });
}
