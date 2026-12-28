import { Image, Machine } from 'nestlet';

const image = await Image.pull('hello-world');
console.log('pulled', image.tags.join(', '));

// Booting a machine does not run the image's ENTRYPOINT or CMD. spawn with imageDefault does.
await using machine = await Machine.start(image);
await using command = await machine.spawn([], { imageDefault: true });
let output = '';
for await (const chunk of command.stdout) output += new TextDecoder().decode(chunk);
console.log(output.split('\n').find((line) => line.startsWith('Hello')));
console.log('exit code:', (await command.exited).code);
