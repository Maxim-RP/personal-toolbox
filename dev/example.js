export function mount(container) {
  const card = document.createElement("div");
  card.className = "pt-card pt-stack";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Activations: 0";
  const actions = document.createElement("div");
  actions.className = "pt-cluster";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "pt-button pt-button--primary";
  button.textContent = "Count action";
  let count = 0;

  function increment() {
    count += 1;
    status.textContent = `Activations: ${count}`;
  }

  button.addEventListener("click", increment);
  actions.append(button);
  card.append(status, actions);
  container.append(card);
  return () => button.removeEventListener("click", increment);
}
