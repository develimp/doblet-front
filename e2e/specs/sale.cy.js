const apiUrl = Cypress.expose('apiUrl')

let token
let budgetItem
let subItem
let client
let baselineSaleIds = []

const authHeaders = () => ({ Authorization: `Bearer ${token}` })

const pickOption = (inputSelector, label) => {
  cy.get(inputSelector).click()
  cy.get(inputSelector)
    .invoke('attr', 'aria-controls')
    .then((menuId) => {
      cy.get(`[id="${menuId}"]`).should('be.visible')
      cy.contains(`[id="${menuId}"] .q-item`, label).should('be.visible').click()
      cy.get('body').should(($body) => {
        const menu = $body.find(`[id="${menuId}"]`)
        if (menu.length) {
          expect(Cypress.dom.isVisible(menu[0]), 'options menu closed').to.eq(false)
        }
      })
    })
}

const pickDate = (label, day, onPicked) => {
  cy.get(`.q-dialog input[aria-label="${label}"]`).click()
  cy.get('.q-date .q-date__calendar-item--in button')
    .filter((_, button) => button.textContent.trim() === String(day))
    .should('have.length', 1)
    .click()
  cy.get('.q-dialog .text-h6').click()
  cy.get('.q-date').should('not.exist')
  cy.get(`.q-dialog input[aria-label="${label}"]`).invoke('val').then(onPicked)
}

const fillInput = (label, value) => {
  cy.get(`.q-dialog input[aria-label="${label}"]`)
    .focus()
    .invoke('val', '')
    .trigger('input')
    .trigger('change')
    .should('have.value', '')
    .type(value)
    .should('have.value', value)
}

const toIsoDate = (value) => {
  const [year, month, day] = value.split(/[-/]/).map(Number)
  return new Date(Date.UTC(year, month - 1, day)).toISOString()
}

const toDisplayDate = (value) => {
  const [year, month, day] = value.split(/[-/]/).map(Number)
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
}

const rowByTicket = (reference) =>
  cy
    .get('tbody tr')
    .filter((_, element) => Cypress.$(element).find('td').eq(9).text().trim() === reference)

const expectSaleRow = (reference, cells) => {
  rowByTicket(reference)
    .should('have.length', 1)
    .within(() => {
      cells.forEach((text, index) => {
        cy.get('td').eq(index).should('have.text', text)
      })
      cy.get('td').eq(10).find('button').should('have.length', 1)
    })
}

describe('Sale List', () => {
  before(() => {
    cy.env(['userEmail', 'userPassword']).then((env) => {
      cy.request('POST', `${apiUrl}/login`, {
        email: env.userEmail,
        password: env.userPassword,
      }).then((response) => {
        token = response.body.token

        cy.request({
          url: `${apiUrl}/budget-items`,
          headers: authHeaders(),
        }).then((budgetItemsResponse) => {
          budgetItem = budgetItemsResponse.body.find((item) => item.name === 'Armes')
          expect(budgetItem, 'seed budget item Armes').to.exist
        })
      })
    })
  })

  beforeEach(() => {
    cy.viewport(1280, 900)
    cy.intercept('GET', '**/sales*').as('getSales')
    cy.login()
    cy.visit('/#/sale/list')
    cy.wait('@getSales')
    cy.contains('tbody tr', 'VTA-2026-001').should('be.visible')

    cy.request({
      url: `${apiUrl}/budget-items/${budgetItem.id}/sub-items`,
      headers: authHeaders(),
    }).then((subItemsResponse) => {
      subItem = subItemsResponse.body.find((item) => item.name === 'armadura Ironman')
      expect(subItem, 'seed sub item armadura Ironman').to.exist
    })

    cy.request({
      url: `${apiUrl}/clients`,
      headers: authHeaders(),
    }).then((clientsResponse) => {
      client = clientsResponse.body.find((item) => item.name === 'New York City Hall')
      expect(client, 'seed client New York City Hall').to.exist
    })

    cy.request({
      url: `${apiUrl}/sales`,
      headers: authHeaders(),
    }).then((response) => {
      baselineSaleIds = response.body.map((sale) => sale.id)
    })
  })

  afterEach(() => {
    if (!token) return

    cy.request({
      url: `${apiUrl}/sales`,
      headers: authHeaders(),
    }).then((response) => {
      const created = response.body.filter((sale) => !baselineSaleIds.includes(sale.id))
      return cy.wrap(created).each((sale) => {
        cy.request({
          method: 'DELETE',
          url: `${apiUrl}/sales/${sale.id}`,
          headers: authHeaders(),
        })
      })
    })
  })

  it('creates a new sale', () => {
    const bodies = []
    let createdId
    let soldDate
    let createdDate

    cy.intercept('GET', '**/budget-items/*/sub-items').as('getSubItems')
    cy.intercept('POST', '**/sales', (request) => {
      bodies.push(request.body)
      request.continue()
    }).as('createSale')

    cy.contains('button', 'Nova venda').click()
    cy.contains('.q-dialog', 'Afegir nova venda').should('be.visible')

    pickOption('.q-dialog input[aria-label="Partida pressupostària *"]', 'Armes')
    cy.wait('@getSubItems')
    pickOption('.q-dialog input[aria-label="Subpartida *"]', 'armadura Ironman')
    pickOption('.q-dialog input[aria-label="Client *"]', 'New York City Hall')
    fillInput('Quantitat *', '175.5')
    pickOption('.q-dialog input[aria-label="Mètode de pagament *"]', 'banc')
    fillInput('Número de factura o tiquet', 'VTA-2026-100')
    pickDate('Data de pagament', 16, (value) => {
      soldDate = value
    })
    fillInput("Nom de l'arxiu associat", 'factura-venda.pdf')
    pickDate('Data de facturació', 21, (value) => {
      createdDate = value
    })
    fillInput('Descripció', 'venda de prova')
    cy.get('.q-dialog input[aria-label="Quantitat *"]').should('have.value', '175.5')
    cy.contains('.q-dialog button', 'Guardar').click()

    cy.wait('@createSale').then((interception) => {
      expect(interception.response.statusCode).to.eq(200)
      createdId = interception.response.body.id
      expect(createdId).to.be.a('number')
    })
    cy.get('.q-dialog').should('not.exist')
    cy.wait('@getSales')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal({
        subItemFk: subItem.id,
        clientFk: client.id,
        amount: 175.5,
        payMethod: 'banc',
        ticketReference: 'VTA-2026-100',
        sold: toIsoDate(soldDate),
        digitizedDocument: 'factura-venda.pdf',
        created: toIsoDate(createdDate),
        description: 'venda de prova',
      })
    })
    cy.get('tbody tr').should('have.length', baselineSaleIds.length + 1)
    cy.then(() =>
      expectSaleRow('VTA-2026-100', [
        'Armes',
        'armadura Ironman',
        'New York City Hall',
        '175.5 €',
        'banc',
        toDisplayDate(soldDate),
        'factura-venda.pdf',
        toDisplayDate(createdDate),
        'venda de prova',
        'VTA-2026-100',
      ]),
    )

    cy.then(() =>
      cy.request({
        url: `${apiUrl}/sales/${createdId}`,
        headers: authHeaders(),
      }),
    ).then((response) => {
      expect(response.body).to.deep.include({
        subItemFk: subItem.id,
        clientFk: client.id,
        amount: 175.5,
        payMethod: 'banc',
        ticketReference: 'VTA-2026-100',
        digitizedDocument: 'factura-venda.pdf',
        description: 'venda de prova',
      })
      expect(response.body.fallaYearFk).to.eq(2027)
      expect(response.body.sold.slice(0, 10)).to.eq(toIsoDate(soldDate).slice(0, 10))
      expect(response.body.created.slice(0, 10)).to.eq(toIsoDate(createdDate).slice(0, 10))
    })
  })

  it('updates an existing sale', () => {
    let createdId
    const bodies = []
    let requestedUrl
    let soldDate
    let createdDate

    cy.request({
      method: 'POST',
      url: `${apiUrl}/sales`,
      headers: authHeaders(),
      body: {
        subItemFk: subItem.id,
        clientFk: client.id,
        amount: 120,
        payMethod: 'efectiu',
        ticketReference: 'VTA-2026-050',
        sold: '2027-02-15T00:00:00.000Z',
        digitizedDocument: 'factura-inicial.pdf',
        created: '2027-02-20T00:00:00.000Z',
        description: 'venda inicial',
      },
    }).then((response) => {
      createdId = response.body.id
    })
    cy.reload()
    cy.wait('@getSales')

    cy.intercept('GET', '**/budget-items/*/sub-items').as('getSubItems')
    cy.intercept('PATCH', '**/sales/*', (request) => {
      bodies.push(request.body)
      requestedUrl = request.url
      request.continue()
    }).as('updateSale')

    rowByTicket('VTA-2026-050').find('button').first().click()
    cy.contains('.q-dialog', 'Editar venda').should('be.visible')
    cy.wait('@getSubItems')

    cy.get('.q-dialog input[aria-label="Quantitat *"]').should('have.value', '120')
    cy.get('.q-dialog input[aria-label="Número de factura o tiquet"]').should(
      'have.value',
      'VTA-2026-050',
    )
    cy.get('.q-dialog input[aria-label="Data de pagament"]').should('have.value', '2027-02-15')
    cy.get(`.q-dialog input[aria-label="Nom de l'arxiu associat"]`).should(
      'have.value',
      'factura-inicial.pdf',
    )
    cy.get('.q-dialog input[aria-label="Data de facturació"]').should('have.value', '2027-02-20')
    cy.get('.q-dialog input[aria-label="Descripció"]').should('have.value', 'venda inicial')

    pickOption('.q-dialog input[aria-label="Mètode de pagament *"]', 'banc')
    fillInput('Quantitat *', '145.25')
    fillInput('Número de factura o tiquet', 'VTA-2026-051')
    pickDate('Data de pagament', 18, (value) => {
      soldDate = value
    })
    fillInput("Nom de l'arxiu associat", 'factura-actualitzada.pdf')
    pickDate('Data de facturació', 23, (value) => {
      createdDate = value
    })
    fillInput('Descripció', 'venda modificada')
    cy.get('.q-dialog input[aria-label="Quantitat *"]').should('have.value', '145.25')
    cy.contains('.q-dialog button', 'Actualitzar').click()

    cy.wait('@updateSale').then((interception) => {
      expect(interception.response.statusCode).to.eq(204)
    })
    cy.get('.q-dialog').should('not.exist')
    cy.wait('@getSales')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal({
        subItemFk: subItem.id,
        clientFk: client.id,
        amount: 145.25,
        payMethod: 'banc',
        ticketReference: 'VTA-2026-051',
        sold: toIsoDate(soldDate),
        digitizedDocument: 'factura-actualitzada.pdf',
        created: toIsoDate(createdDate),
        description: 'venda modificada',
      })
      expect(requestedUrl).to.contain(`/sales/${createdId}`)
    })
    cy.get('tbody tr').should('have.length', baselineSaleIds.length + 1)
    rowByTicket('VTA-2026-050').should('have.length', 0)
    cy.then(() =>
      expectSaleRow('VTA-2026-051', [
        'Armes',
        'armadura Ironman',
        'New York City Hall',
        '145.25 €',
        'banc',
        toDisplayDate(soldDate),
        'factura-actualitzada.pdf',
        toDisplayDate(createdDate),
        'venda modificada',
        'VTA-2026-051',
      ]),
    )

    cy.then(() =>
      cy.request({
        url: `${apiUrl}/sales/${createdId}`,
        headers: authHeaders(),
      }),
    ).then((response) => {
      expect(response.body).to.deep.include({
        subItemFk: subItem.id,
        clientFk: client.id,
        amount: 145.25,
        payMethod: 'banc',
        ticketReference: 'VTA-2026-051',
        digitizedDocument: 'factura-actualitzada.pdf',
        description: 'venda modificada',
      })
      expect(response.body.fallaYearFk).to.eq(2027)
      expect(response.body.sold.slice(0, 10)).to.eq(toIsoDate(soldDate).slice(0, 10))
      expect(response.body.created.slice(0, 10)).to.eq(toIsoDate(createdDate).slice(0, 10))
    })
  })
})
