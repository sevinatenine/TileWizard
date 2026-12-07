# TileWizard

![Running](./assets/running.png)

TileWizard is a DND map editor. It allows you to quickly make DND maps, create walls and doors and to easily add objects, furniture, items, and other DND props. It allows you to easily save and load the map, export it as an image and print it out. There is also a level system that lets you easily align stairs and trapdoors to make multi-story structures.

## Why?

I made this project because I don't like very many existing DND map editors and many of the good ones are paid. This a simple solution to the problem I created in a short period of time, so it could use more work.

## Controls

There are 10 different tools for creating rooms, adding walls and doors and creating objects. Ctrl + click does the reverse of any tool.

## Trying

Visit [here](https://tilewizard.netlify.app).

## Running Yourself

There is no backend server needed so you can just clone this repository and run a local HTTP server. An HTTP server is needed because it uses fetch for a JSON file and CORS prevents it on a file:// url. 