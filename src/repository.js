'use strict';

const fs = require('node:fs');
const path = require('node:path');

class FileRepository {
  constructor(filePath = path.join(__dirname, '..', 'data', 'catalog.json')) {
    this.filePath = filePath;
  }

  loadCatalog() {
    const catalog = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    if (!Array.isArray(catalog.cities) || !Array.isArray(catalog.transitEdges)) {
      throw new TypeError(`Invalid local catalog format: ${this.filePath}`);
    }
    return catalog;
  }
}

module.exports = { FileRepository };
