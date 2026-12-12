// Solid JSX: `class` and `for` are its attribute names, and the text is valid in any JSX.
export const Gate = () => (
  <form>
    <label for="age">Age</label>
    <input id="age" class="age" />
    <p role="status">I'm 18 or older</p>
  </form>
);
