export class RecentValueCache<Key, Value>
{
  private readonly entries = new Map<Key, Value>();
  private readonly capacity: number;

  constructor(capacity: number)
  {
    this.capacity = capacity;
  }

  get(key: Key, compute: (key: Key) => Value): Value
  {
    if (this.entries.has(key)) {
      const value = this.entries.get(key) as Value;

      this.entries.delete(key);
      this.entries.set(key, value);

      return value;
    }

    const value = compute(key);

    if (this.entries.size >= this.capacity) {
      const oldest = this.entries.keys().next();

      if (oldest.done !== true) {
        this.entries.delete(oldest.value);
      }
    }

    this.entries.set(key, value);

    return value;
  }
}
