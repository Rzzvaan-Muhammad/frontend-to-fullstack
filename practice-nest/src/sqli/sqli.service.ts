import { BadRequestException, Injectable, NotImplementedException } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * L20 · SQL injection. All on the seeded customers/orders tables. Read-only queries.
 *
 *  1  findBuggy / sortBuggy / searchBuggy (ready)  user input glued INTO the SQL text
 *  2  find   (TODO)  a value → a $1 parameter: the input can never become SQL
 *  3  sort   (TODO)  a column name can't be a parameter → allow-list it
 *  4  search (TODO)  LIKE: parameter AND escape %, _ and \ so the user searches literally
 */
@Injectable()
export class SqliService {
  constructor(private readonly ds: DataSource) {}

  /** BUGGY: ?email=' OR '1'='1  →  WHERE email = '' OR '1'='1'  (every customer) */
  async findBuggy(email: string) {
    const rows = await this.ds.query(`SELECT id, email FROM customers WHERE email = '${email}' ORDER BY id LIMIT 50`);
    return { count: rows.length, rows: rows.slice(0, 3) };
  }

  /** BUGGY: ?sort=id;SELECT pg_sleep(2) runs a SECOND statement (pg allows several when there are no parameters) */
  async sortBuggy(sort: string, dir: string) {
    const rows = await this.ds.query(`SELECT id, total, status FROM orders WHERE customer_id = 1 ORDER BY ${sort} ${dir} LIMIT 5`);
    const list = Array.isArray(rows[0]) ? rows[0] : rows; // several statements → an array of results
    return { rows: list };
  }

  /** BUGGY: ?q=' OR 'a'='a → everything; and even without injection, ?q=% matches every email */
  async searchBuggy(q: string) {
    const rows = await this.ds.query(`SELECT id, email FROM customers WHERE email ILIKE '%${q}%' ORDER BY id LIMIT 50`);
    return { count: rows.length, rows: rows.slice(0, 3) };
  }

  /**
   * 2 (TODO): the same query with the value as a PARAMETER:
   *   this.ds.query(`SELECT id, email FROM customers WHERE email = $1 ORDER BY id LIMIT 50`, [email])
   * The SQL text and the value travel separately: Postgres parses the SQL first, then plugs the value in as
   * plain data, so quotes in it are just characters. Return { count, rows: rows.slice(0, 3) }.
   */
  async find(email: string) {
    throw new NotImplementedException('TODO L20 step 2: $1 parameter');
  }

  /**
   * 3 (TODO): identifiers (column names, ASC/DESC) can't be $1 parameters. Allow-list them:
   *   const SORTS: Record<string, string> = { id: 'id', total: 'total', newest: 'created_at' };
   *   const col = SORTS[sort]; const d = dir?.toLowerCase() === 'asc' ? 'ASC' : dir?.toLowerCase() === 'desc' ? 'DESC' : null;
   *   unknown sort or dir → throw new BadRequestException(`sort must be one of: ${Object.keys(SORTS).join(', ')}`)
   *   then build the SQL from YOUR strings only: `... ORDER BY ${col} ${d}, id LIMIT 5`  (no user text inside)
   * Return { rows }.
   */
  async sort(sort: string, dir: string) {
    throw new NotImplementedException('TODO L20 step 3: allow-list');
  }

  /**
   * 4 (TODO): search emails that CONTAIN q, literally.
   *  - escape LIKE's own wildcards first:  const esc = q.replace(/[\\%_]/g, (c) => '\\' + c);
   *  - then a parameter:  WHERE email ILIKE $1 ESCAPE '\\'   with ['%' + esc + '%']
   * Without the escape, q = '%' or '_' still matches everything (not injection, but a wrong result and a
   * full-table scan an attacker can trigger cheaply). Return { count, rows: rows.slice(0, 3) }.
   */
  async search(q: string) {
    throw new NotImplementedException('TODO L20 step 4: parameter + escape');
  }
}

void BadRequestException;
